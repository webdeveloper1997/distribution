import {test,after,before} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {initializeApp,deleteApp} from 'firebase/app';
import {connectFirestoreEmulator,doc,getFirestore,serverTimestamp,setDoc,terminate} from 'firebase/firestore';
import {journaledSetDoc} from '../lib/backup-journal-writes';

// The candidate rule here is intentionally incomplete. These tests expose why
// allowing optional journal writes cannot establish complete backup coverage.
const project='demo-journal-rules',host='http://127.0.0.1:18086';
const root=host+'/v1/projects/'+project+'/databases/(default)/documents/';
const adminApp=initializeApp({projectId:project,apiKey:'demo',appId:'demo'},'journal-rules-admin');
const staffApp=initializeApp({projectId:project,apiKey:'demo',appId:'demo'},'journal-rules-staff');
const admin=getFirestore(adminApp),staff=getFirestore(staffApp);
connectFirestoreEmulator(admin,'127.0.0.1',18086,{mockUserToken:{sub:'admin',user_id:'admin'}});
connectFirestoreEmulator(staff,'127.0.0.1',18086,{mockUserToken:{sub:'staff',user_id:'staff'}});

before(async()=>{
 const source=await readFile(new URL('../firestore.rules',import.meta.url),'utf8');
 const candidate=`  match /backupJournal/{id} {
   allow create: if member(false) && request.resource.data.keys().hasOnly(['version','paths','committedAt'])
    && request.resource.data.version == 1 && request.resource.data.paths is list
    && request.resource.data.paths.size() > 0 && request.resource.data.committedAt == request.time;
  }
`;
 const rules=source.replace('  match /approvalRequests/{id} {',candidate+'  match /approvalRequests/{id} {');
 assert.notEqual(rules,source);
 const loaded=await fetch(host+'/emulator/v1/projects/'+project+':securityRules',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({rules:{files:[{name:'firestore.rules',content:rules}]}})});
 assert.equal(loaded.ok,true,await loaded.text());
 for(const [uid,role] of [['admin','admin'],['staff','salesman']]){
  const response=await fetch(root+'users/'+uid,{method:'PATCH',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify({fields:{active:{booleanValue:true},role:{stringValue:role}}})});
  assert.equal(response.ok,true);
 }
});
after(async()=>{await Promise.all([terminate(admin),terminate(staff)]);await Promise.all([deleteApp(adminApp),deleteApp(staffApp)]);});

test('optional journal rule does not prevent unjournaled older-client writes',async()=>{
 await setDoc(doc(admin,'retailerTags','legacy'),{name:'Legacy',createdBy:'admin',createdAt:serverTimestamp()});
 const response=await fetch(root+'backupJournal',{headers:{Authorization:'Bearer owner'}});
 const body=await response.json();
 assert.equal((body.documents??[]).length,0);
});

test('prototype direct write adds its journal using current business rules',async()=>{
 await journaledSetDoc(doc(admin,'retailerTags','instrumented'),{name:'Tracked',createdBy:'admin',createdAt:serverTimestamp()});
 const response=await fetch(root+'backupJournal',{headers:{Authorization:'Bearer owner'}});
 const body=await response.json();
 assert.equal(body.documents.length,1);
 assert.equal(body.documents[0].fields.paths.arrayValue.values[0].stringValue,'retailerTags/instrumented');
});

test('a permitted actor can forge an optional journal event without a business change',async()=>{
 await setDoc(doc(staff,'backupJournal','forged'),{version:1,paths:['cashAccounts/cash'],committedAt:serverTimestamp()});
 const response=await fetch(root+'backupJournal/forged',{headers:{Authorization:'Bearer owner'}});
 assert.equal(response.ok,true);
});

test('journal instrumentation does not grant staff access to private assets',async()=>{
 await assert.rejects(journaledSetDoc(doc(staff,'assets','forbidden'),{name:'Forbidden'}),(error:{code:string})=>error.code==='permission-denied');
 const response=await fetch(root+'backupJournal',{headers:{Authorization:'Bearer owner'}});
 const body=await response.json();
 assert.equal(body.documents.length,2);
});
