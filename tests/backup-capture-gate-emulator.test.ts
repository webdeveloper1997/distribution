import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {initializeApp,deleteApp} from 'firebase/app';
import {getFirestore,connectFirestoreEmulator,doc,setDoc,getDoc,writeBatch,arrayUnion,serverTimestamp,terminate} from 'firebase/firestore';
const project='demo-capture',host='http://127.0.0.1:18086';
const app=initializeApp({projectId:project,apiKey:'demo',appId:'demo'},'capture-gate');
const db=getFirestore(app);
connectFirestoreEmulator(db,'127.0.0.1',18086,{mockUserToken:{sub:'admin',user_id:'admin'}});
before(async()=>{
 let rules=await readFile(new URL('../firestore.rules',import.meta.url),'utf8');
 const original='function currentProfile() { return get(/databases/$(database)/documents/users/$(request.auth.uid)).data; }';
 assert.ok(rules.includes(original));
 rules=rules.replace(original,`function currentProfile() {
  return request.method in ['get','list'] || captured() ? get(/databases/$(database)/documents/users/$(request.auth.uid)).data : {};
 }
 function captured() {
  let active=getAfter(/databases/$(database)/documents/backupActive/$(request.auth.uid)).data;
  let marker=getAfter(active.marker).data;
  return active.committedAt == request.time && marker.committedAt == request.time && marker.paths.hasAny([request.path]);
 }
 function captureOwner(uid) {
  let p=get(/databases/$(database)/documents/users/$(request.auth.uid)).data;
  return request.auth != null && request.auth.uid == uid && p.active == true
   && p.role in ['admin','accountant','salesman','zic-salesperson'];
 }
 match /backupActive/{uid} {
  allow create,update: if captureOwner(uid) && request.resource.data.keys().hasOnly(['marker','committedAt'])
   && request.resource.data.marker == /databases/$(database)/documents/backupDirty/$(uid + '_day')
   && request.resource.data.committedAt == request.time;
 }
 match /backupDirty/{key} {
  allow create,update: if captureOwner(request.auth.uid) && key == request.auth.uid + '_day'
   && request.resource.data.keys().hasOnly(['paths','committedAt']) && request.resource.data.paths is list
   && (resource == null || request.resource.data.paths.hasAll(resource.data.paths))
   && request.resource.data.committedAt == request.time;
 }`);
 const loaded=await fetch(host+'/emulator/v1/projects/'+project+':securityRules',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({rules:{files:[{name:'firestore.rules',content:rules}]}})});
 assert.equal(loaded.ok,true,await loaded.text());
 const root=host+'/v1/projects/'+project+'/databases/(default)/documents/';
 const seeded=await fetch(root+'users/admin',{method:'PATCH',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify({fields:{active:{booleanValue:true},role:{stringValue:'admin'}}})});
 assert.equal(seeded.ok,true);
});
after(async()=>{await terminate(db);await deleteApp(app);});
test('central profile gate rejects legacy writes and accepts atomic path-reference capture',async()=>{
 const tag=doc(db,'retailerTags','capture');
 await assert.rejects(setDoc(tag,{name:'Capture',createdBy:'admin',createdAt:serverTimestamp()}));
 const batch=writeBatch(db),marker=doc(db,'backupDirty','admin_day');
 batch.set(tag,{name:'Capture',createdBy:'admin',createdAt:serverTimestamp()});
 batch.set(marker,{paths:arrayUnion(tag),committedAt:serverTimestamp()},{merge:true});
 batch.set(doc(db,'backupActive','admin'),{marker,committedAt:serverTimestamp()});
 await batch.commit();
});

test('a fresh marker for an unrelated path cannot authorize a business write',async()=>{
 const tag=doc(db,'retailerTags','untracked'),marker=doc(db,'backupDirty','admin_day');
 const batch=writeBatch(db);
 batch.set(tag,{name:'Untracked',createdBy:'admin',createdAt:serverTimestamp()});
 batch.set(marker,{paths:arrayUnion(doc(db,'retailerTags','different')),committedAt:serverTimestamp()},{merge:true});
 batch.set(doc(db,'backupActive','admin'),{marker,committedAt:serverTimestamp()});
 await assert.rejects(batch.commit());
});
test('an ordinary read does not require a capture write',async()=>{
 const snapshot=await getDoc(doc(db,'retailerTags','capture'));
 assert.equal(snapshot.data()?.name,'Capture');
});
