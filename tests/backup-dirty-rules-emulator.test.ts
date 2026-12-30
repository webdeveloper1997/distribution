import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {initializeApp,deleteApp} from 'firebase/app';
import {createMockUserToken} from '@firebase/util';
import {arrayUnion,connectFirestoreEmulator,deleteDoc,doc,getFirestore,serverTimestamp,setDoc,terminate,updateDoc,writeBatch} from 'firebase/firestore';

// Experimental rules apply to this isolated emulator project only.
const project='demo-dirty-rules',host='http://127.0.0.1:18086';
const root=host+'/v1/projects/'+project+'/databases/(default)/documents/';
const app=initializeApp({projectId:project,apiKey:'demo',appId:'demo'},'dirty-rules-admin');
const db=getFirestore(app);
connectFirestoreEmulator(db,'127.0.0.1',18086,{mockUserToken:{sub:'admin',user_id:'admin'}});

before(async()=>{
 const source=await readFile(new URL('../firestore.rules',import.meta.url),'utf8');
 const candidate=`  function dirtyIncludes(table,id) {
   let state = getAfter(businessPath('backupDirty',request.auth.uid)).data;
   return state.committedAt == request.time && state.paths.hasAny([table+'/'+id]);
  }
  match /backupDirty/{uid} {
   allow get, delete: if request.auth != null && request.auth.uid == 'backup-worker';
   allow create: if member(false) && request.auth.uid == uid
    && request.resource.data.keys().hasOnly(['paths','committedAt'])
    && request.resource.data.paths is list && request.resource.data.committedAt == request.time;
   allow update: if member(false) && request.auth.uid == uid
    && request.resource.data.keys().hasOnly(['paths','committedAt'])
    && request.resource.data.paths is list && request.resource.data.paths.hasAll(resource.data.paths)
    && request.resource.data.committedAt == request.time;
  }
`;
 let rules=source.replace('  match /approvalRequests/{id} {',candidate+'  match /approvalRequests/{id} {');
 const original=`   allow create: if accountActivityOwner()
    && tagCreationFields(request.resource.data,request.auth.uid,request.time);
   allow update: if accountActivityOwner()
    && tagUpdateFields(resource.data,request.resource.data,request.auth.uid,request.time);
   allow delete: if accountActivityOwner();`;
 const replacement=`   allow create: if accountActivityOwner()
    && tagCreationFields(request.resource.data,request.auth.uid,request.time) && dirtyIncludes('retailerTags',id);
   allow update: if accountActivityOwner()
    && tagUpdateFields(resource.data,request.resource.data,request.auth.uid,request.time) && dirtyIncludes('retailerTags',id);
   allow delete: if accountActivityOwner() && dirtyIncludes('retailerTags',id);`;
 assert.ok(rules.includes(original));
 rules=rules.replace(original,replacement);
 const loaded=await fetch(host+'/emulator/v1/projects/'+project+':securityRules',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({rules:{files:[{name:'firestore.rules',content:rules}]}})});
 assert.equal(loaded.ok,true,await loaded.text());
 const seed=await fetch(root+'users/admin',{method:'PATCH',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify({fields:{active:{booleanValue:true},role:{stringValue:'admin'}}})});
 assert.equal(seed.ok,true);
});
after(async()=>{await terminate(db);await deleteApp(app);});

test('a legacy unjournaled tag write is rejected by the strict candidate rule',async()=>{
 await assert.rejects(setDoc(doc(db,'retailerTags','legacy'),{name:'Legacy',createdBy:'admin',createdAt:serverTimestamp()}),(error:{code:string})=>error.code==='permission-denied');
});

test('tag create, edit and delete succeed only with same-commit markers',async()=>{
 const tag=doc(db,'retailerTags','safe'),dirty=doc(db,'backupDirty','admin');
 const marker=()=>({paths:arrayUnion('retailerTags/safe'),committedAt:serverTimestamp()});
 const create=writeBatch(db);
 create.set(tag,{name:'First',createdBy:'admin',createdAt:serverTimestamp()});
 create.set(dirty,marker(),{merge:true});
 await create.commit();
 const edit=writeBatch(db);
 edit.update(tag,{name:'Second',updatedBy:'admin',updatedAt:serverTimestamp()});
 edit.set(dirty,marker(),{merge:true});
 await edit.commit();
 await assert.rejects(deleteDoc(tag),(error:{code:string})=>error.code==='permission-denied');
 const remove=writeBatch(db);
 remove.delete(tag);
 remove.set(dirty,marker(),{merge:true});
 await remove.commit();
});

test('a client cannot remove pending paths or delete its dirty marker',async()=>{
 const dirty=doc(db,'backupDirty','admin');
 await assert.rejects(updateDoc(dirty,{paths:[],committedAt:serverTimestamp()}),(error:{code:string})=>error.code==='permission-denied');
 await assert.rejects(deleteDoc(dirty),(error:{code:string})=>error.code==='permission-denied');
});

test('worker can clear only the exact marker version it backed up',async()=>{
 const token=createMockUserToken({sub:'backup-worker',user_id:'backup-worker'},project);
 const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
 const read=async()=>{
  const response=await fetch(root+'backupDirty/admin',{headers});
  assert.equal(response.ok,true,await response.clone().text());
  return response.json() as Promise<{updateTime:string}>;
 };
 const old=await read();
 const tag=doc(db,'retailerTags','later'),dirty=doc(db,'backupDirty','admin');
 const batch=writeBatch(db);
 batch.set(tag,{name:'Later',createdBy:'admin',createdAt:serverTimestamp()});
 batch.set(dirty,{paths:arrayUnion('retailerTags/later'),committedAt:serverTimestamp()},{merge:true});
 await batch.commit();
 const clear=async(version:string)=>fetch(root.slice(0,-1)+':commit',{
  method:'POST',headers,body:JSON.stringify({writes:[{
   delete:`projects/${project}/databases/(default)/documents/backupDirty/admin`,
   currentDocument:{updateTime:version},
  }]})
 });
 const stale=await clear(old.updateTime);
 assert.equal(stale.ok,false,'a newer change must not be erased');
 const current=await read();
 assert.notEqual(current.updateTime,old.updateTime);
 const committed=await clear(current.updateTime);
 assert.equal(committed.ok,true,await committed.text());
 const denied=await fetch(root+'users/admin',{headers});
 assert.equal(denied.ok,false,'the worker must not read unrelated business data');
});
