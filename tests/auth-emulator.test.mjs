import {test,after} from 'node:test';
import {build} from 'esbuild';
// Keep the TS helper and this ESM test on the same Firebase SDK instance.
const presenceModule=build({entryPoints:['lib/account-presence-write.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'shared-sdk',setup(b){b.onResolve({filter:/^firebase\/firestore$/},()=>({path:import.meta.resolve('firebase/firestore'),external:true}));}}]}).then(result=>import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64')));
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createServer,connect as connectSocket} from 'node:net';
import {initializeApp,deleteApp} from 'firebase/app';
import {initializeAuth,inMemoryPersistence,connectAuthEmulator,signInWithEmailAndPassword,signOut} from 'firebase/auth';
import {initializeFirestore,memoryLocalCache,connectFirestoreEmulator,collection,doc,getDoc,getDocFromServer,getDocsFromServer,getDocFromCache,query,orderBy,documentId,limit,where,setDoc,updateDoc,writeBatch,serverTimestamp,runTransaction,deleteDoc,disableNetwork,enableNetwork,setLogLevel} from 'firebase/firestore';
import {seedLocalAccounts,localProject,fields} from '../scripts/seed-local-auth.mjs';

// These addresses and project ID are deliberately fixed to local emulators.
const authRoot='http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1';
const root=`http://127.0.0.1:18080/v1/projects/${localProject}/databases/(default)/documents`;
const accounts=await seedLocalAccounts();const clients=[],cleanup=[];
setLogLevel('silent');
const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Karachi',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
async function owner(path,method='GET',body){const r=await fetch(root+path,{method,headers:{'Content-Type':'application/json',Authorization:'Bearer owner'},...(body?{body:JSON.stringify(body)}:{})});if(!r.ok)throw Error(`Local owner request failed: ${r.status} ${await r.text()}`);return r.status===204?null:r.json();}
async function client(account,firestorePort=18080){
 const app=initializeApp({projectId:localProject,apiKey:'demo-recovery-api-key',authDomain:'demo-recovery.firebaseapp.com'},'test-'+randomUUID());
 const auth=initializeAuth(app,{persistence:inMemoryPersistence});connectAuthEmulator(auth,'http://127.0.0.1:19099',{disableWarnings:true});
 const db=initializeFirestore(app,{localCache:memoryLocalCache(),experimentalForceLongPolling:true});connectFirestoreEmulator(db,'127.0.0.1',firestorePort);
 clients.push(app);if(account)await signInWithEmailAndPassword(auth,account.email,account.password);return {app,auth,db};
}
async function recovery(c,overrides={}){
 const id='auth-test-'+randomUUID();cleanup.push('/entries/'+id);
 const entry={retailerId:'local-aabpara',type:'recovery',amount:100,note:'Local authentication test',date:day,dueDate:'',createdAt:new Date().toISOString(),createdBy:c.auth.currentUser.uid,createdRole:accounts.find(a=>a.uid===c.auth.currentUser.uid).role,status:['admin','accountant'].includes(accounts.find(a=>a.uid===c.auth.currentUser.uid).role)?'approved':'pending',...overrides};
 const batch=writeBatch(c.db);batch.set(doc(c.db,'entries',id),entry);batch.update(doc(c.db,'retailers','local-aabpara'),{ledgerUpdatedAt:serverTimestamp()});return {id,entry,commit:()=>batch.commit()};
}
after(async()=>{for(const path of cleanup)await owner(path,'DELETE').catch(()=>{});for(const app of clients)await deleteApp(app);});

test('anonymous visitors cannot read accounts or modify reports',async()=>{const c=await client();await assert.rejects(getDocsFromServer(collection(c.db,'retailers')),e=>e.code==='permission-denied');await assert.rejects(updateDoc(doc(c.db,'dailySalesReports','missing'),{reviewed:true}),e=>['permission-denied','not-found'].includes(e.code));});
test('wrong passwords cannot establish a session',async()=>{const c=await client();await assert.rejects(signInWithEmailAndPassword(c.auth,accounts[0].email,'WrongPassword123!'));assert.equal(c.auth.currentUser,null);});
test('both approved roles can read the same retailers and only their own access profile',async()=>{
 for(const account of accounts){const c=await client(account);const retailers=await getDocsFromServer(collection(c.db,'retailers'));assert.ok(retailers.size>=3);const profile=await getDocFromServer(doc(c.db,'users',account.uid));assert.equal(profile.data().role,account.role);await assert.rejects(getDocFromServer(doc(c.db,'users',accounts.find(a=>a.uid!==account.uid).uid)),e=>e.code==='permission-denied');await assert.rejects(getDocsFromServer(collection(c.db,'users')),e=>e.code==='permission-denied');await assert.rejects(updateDoc(doc(c.db,'users',account.uid),{role:'admin'}),e=>e.code==='permission-denied');}
});
test('both roles can create attributed recoveries; missing signals and forged creators are rejected',async()=>{
 for(const account of accounts){const c=await client(account);const created=await recovery(c);await created.commit();const saved=await getDocFromServer(doc(c.db,'entries',created.id));assert.equal(saved.data().createdBy,account.uid);assert.equal(saved.data().amount,100);const forged=await recovery(c,{createdBy:'somebody-else'});await assert.rejects(forged.commit(),e=>e.code==='permission-denied');const unsignaled='auth-test-'+randomUUID();cleanup.push('/entries/'+unsignaled);await assert.rejects(setDoc(doc(c.db,'entries',unsignaled),created.entry),e=>e.code==='permission-denied');}
});
test('Salesman cannot correct an approved Admin entry but can correct their own pending recovery',async()=>{
 const admin=await client(accounts[0]),salesman=await client(accounts[1]);const created=await recovery(admin);await created.commit();
 async function correct(id){return runTransaction(salesman.db,async transaction=>{const ref=doc(salesman.db,'entries',id);const before=(await transaction.get(ref)).data();const updatedAt=new Date().toISOString();transaction.update(ref,{amount:200,note:'Corrected local test',updatedAt,updatedBy:accounts[1].uid,revisions:[{amount:before.amount,date:before.date,note:before.note,editedAt:updatedAt}]});transaction.update(doc(salesman.db,'retailers','local-aabpara'),{ledgerUpdatedAt:serverTimestamp()});});}
 await assert.rejects(correct(created.id),e=>e.code==='permission-denied');const own=await recovery(salesman);await own.commit();await correct(own.id);const saved=(await getDocFromServer(doc(admin.db,'entries',own.id))).data();assert.equal(saved.amount,200);assert.equal(saved.status,'pending');assert.equal(saved.createdBy,accounts[1].uid);assert.equal(saved.revisions[0].amount,100);
});
test('superseded manual DSR records are archived: only admin can read, and neither role can create, review or delete them',async()=>{
 const id='auth-test-'+randomUUID();cleanup.push('/dailySalesReports/'+id);const report={date:day,salesman:'Archived',route:'Old route',rows:[],expenses:0,handedOver:0,createdAt:new Date().toISOString(),reviewed:false};await owner('/dailySalesReports/'+id,'PATCH',{fields:fields(report)});
 for(const account of accounts){const c=await client(account),ref=doc(c.db,'dailySalesReports',id);if(account.role==='admin'||account.role==='accountant')assert.equal((await getDocFromServer(ref)).exists(),true);else await assert.rejects(getDocFromServer(ref),e=>e.code==='permission-denied');await assert.rejects(updateDoc(ref,{reviewed:true}),e=>e.code==='permission-denied');await assert.rejects(deleteDoc(ref),e=>e.code==='permission-denied');await assert.rejects(setDoc(doc(c.db,'dailySalesReports',id+'-new'),report),e=>e.code==='permission-denied');}
});
test('an authenticated but unapproved user cannot access business data or approve themselves',async()=>{
 const email='unapproved-'+randomUUID()+'@example.test',password='LocalTest123!';const response=await fetch(authRoot+'/accounts:signUp?key=demo',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true})});const record=await response.json();assert.ok(record.localId);const c=await client({email,password});await assert.rejects(getDocsFromServer(collection(c.db,'retailers')),e=>e.code==='permission-denied');await assert.rejects(setDoc(doc(c.db,'users',record.localId),{name:'Self',email,active:true,role:'admin'}),e=>e.code==='permission-denied');
 const deleted=await fetch(authRoot+'/accounts:delete?key=demo',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:record.idToken})});assert.equal(deleted.ok,true);
});
test('deactivating membership blocks server access even with an existing login',async()=>{
 const account=accounts[1],c=await client(account);await getDocFromServer(doc(c.db,'retailers','local-aabpara'));
 try{await owner('/users/'+account.uid+'?updateMask.fieldPaths=active','PATCH',{fields:fields({active:false})});await assert.rejects(getDocFromServer(doc(c.db,'retailers','local-aabpara')),e=>e.code==='permission-denied');assert.equal(c.auth.currentUser.uid,account.uid);}finally{await owner('/users/'+account.uid+'?updateMask.fieldPaths=active','PATCH',{fields:fields({active:true})});}
});
test('an offline recovery stays queued with its original user and synchronizes after reconnecting',async()=>{
 const c=await client(accounts[1]);await getDocFromServer(doc(c.db,'retailers','local-aabpara'));await disableNetwork(c.db);
 const created=await recovery(c);let committed=false;const saving=created.commit().then(()=>{committed=true;});
 try{const cached=await getDocFromCache(doc(c.db,'entries',created.id));assert.equal(cached.data().createdBy,accounts[1].uid);assert.equal(cached.metadata.hasPendingWrites,true);assert.equal(committed,false);assert.equal(c.auth.currentUser.uid,accounts[1].uid);}finally{await enableNetwork(c.db);}
 await saving;const saved=await getDocFromServer(doc(c.db,'entries',created.id));assert.equal(saved.metadata.hasPendingWrites,false);assert.equal(saved.data().createdBy,accounts[1].uid);
});
test('new query patterns remain authorized for either approved role',async()=>{
 const c=await client(accounts[1]);await assert.rejects(getDocsFromServer(query(collection(c.db,'dailySalesReports'),orderBy('date','desc'),orderBy(documentId(),'desc'),limit(20))),e=>e.code==='permission-denied');await getDocsFromServer(query(collection(c.db,'entries'),where('retailerId','==','local-aabpara'),orderBy(documentId()),limit(200)));await getDocsFromServer(query(collection(c.db,'ledgerArchives'),where('retailerIds','array-contains','local-aabpara'),orderBy(documentId()),limit(200)));await signOut(c.auth);await assert.rejects(getDocsFromServer(collection(c.db,'retailers')),e=>e.code==='permission-denied');
});

test('both roles are denied new payment plans, including old-client submissions',async()=>{for(const account of accounts){const c=await client(account);const plan=await recovery(c,{type:'promise',amount:0,note:'Legacy client plan',dueDate:day});await assert.rejects(plan.commit(),e=>e.code==='permission-denied');}});

test('anonymous visitors cannot read the retailer tag catalog',async()=>{const c=await client();await assert.rejects(getDocsFromServer(collection(c.db,'retailerTags')),e=>e.code==='permission-denied');});

test('route catalog is member-readable and admin-writable; salesman and anonymous mutations are denied',async()=>{
 const admin=await client(accounts.find(a=>a.role==='admin')),salesman=await client(accounts.find(a=>a.role==='salesman')),anonymous=await client();
 const path='/settings/routeManagement';cleanup.push(path);
 const ref=c=>doc(c.db,'settings','routeManagement');
 const data=c=>({catalog:{areas:[],routes:[{id:'r',name:'Test route'}]},updatedBy:c.auth.currentUser.uid,updatedAt:serverTimestamp()});
 await assert.rejects(getDocFromServer(ref(anonymous)),e=>e.code==='permission-denied');
 await assert.rejects(setDoc(ref(salesman),data(salesman)),e=>e.code==='permission-denied');
 await setDoc(ref(admin),data(admin));assert.equal((await getDocFromServer(ref(salesman))).data().catalog.routes[0].name,'Test route');
 await assert.rejects(updateDoc(ref(salesman),data(salesman)),e=>e.code==='permission-denied');
 await assert.rejects(deleteDoc(ref(admin)),e=>e.code==='permission-denied');
 await assert.rejects(setDoc(ref(admin),{...data(admin),updatedBy:'forged'}),e=>e.code==='permission-denied');
 await assert.rejects(setDoc(ref(admin),{...data(admin),catalog:{areas:[],routes:Array.from({length:101},()=>({id:'r',name:'X'}))}}),e=>e.code==='permission-denied');
});

test('ZIC salesperson has salesman permissions with distinct role and trusted display names',async()=>{
 const account=accounts.find(a=>a.role==='zic-salesperson'),hassan=await client(account),salesman=await client(accounts.find(a=>a.role==='salesman')),admin=await client(accounts.find(a=>a.role==='admin'));
 assert.ok((await getDocsFromServer(collection(hassan.db,'retailers'))).size>0);
 assert.equal((await getDocFromServer(doc(hassan.db,'staffDirectory',account.uid))).data().name,'Hassan');
 for(const c of [hassan,salesman,admin])await assert.rejects(setDoc(doc(c.db,'staffDirectory',account.uid),{name:'Forged',role:'admin'}),e=>e.code==='permission-denied');
 for(const type of ['recovery','sale','cash-sale','note-change']){
  const pending=await recovery(hassan,{type,...(type==='note-change'?{amount:0,previousNote:'Local testing account',baseNotes:'Local testing account'}:{})});await pending.commit();
  const ref=doc(hassan.db,'entries',pending.id);assert.equal((await getDocFromServer(ref)).data().createdRole,'zic-salesperson');
  if(type!=='note-change'){
   const editedAt=new Date().toISOString(),revision={amount:pending.entry.amount,date:pending.entry.date,note:pending.entry.note,editedAt};
   const edit=writeBatch(hassan.db);edit.update(ref,{amount:200,updatedBy:account.uid,updatedAt:editedAt,revisions:[revision]});edit.update(doc(hassan.db,'retailers','local-aabpara'),{ledgerUpdatedAt:serverTimestamp()});await edit.commit();
   const denied=writeBatch(salesman.db);denied.update(doc(salesman.db,'entries',pending.id),{amount:201});denied.update(doc(salesman.db,'retailers','local-aabpara'),{ledgerUpdatedAt:serverTimestamp()});await assert.rejects(denied.commit(),e=>e.code==='permission-denied');
   const review=writeBatch(admin.db);review.update(doc(admin.db,'entries',pending.id),{status:'approved',reviewedBy:admin.auth.currentUser.uid,reviewedAt:serverTimestamp()});review.update(doc(admin.db,'retailers','local-aabpara'),{ledgerUpdatedAt:serverTimestamp()});await review.commit();
   const later=new Date(Date.now()+1000).toISOString(),after=writeBatch(hassan.db);after.update(ref,{amount:201,updatedBy:account.uid,updatedAt:later,revisions:[revision,{amount:200,date:pending.entry.date,note:pending.entry.note,editedAt:later}]});after.update(doc(hassan.db,'retailers','local-aabpara'),{ledgerUpdatedAt:serverTimestamp()});await assert.rejects(after.commit(),e=>e.code==='permission-denied');
  }
 }
 for(const overrides of [{status:'approved'},{createdRole:'salesman'},{createdName:'Tajammul'},{type:'adjustment'}]){const bad=await recovery(hassan,overrides);await assert.rejects(bad.commit(),e=>e.code==='permission-denied');}
 for(const fields of [{name:'Changed'},{area:'Ali Pur'},{notes:'Changed'},{tagIds:['test']},{location:'Changed'},{deletedAt:serverTimestamp(),deletedBy:account.uid}])await assert.rejects(updateDoc(doc(hassan.db,'retailers','local-aabpara'),fields),e=>e.code==='permission-denied');
 await assert.rejects(setDoc(doc(hassan.db,'users',account.uid),{name:'Hassan',role:'admin',active:true,email:account.email}),e=>e.code==='permission-denied');
 await assert.rejects(setDoc(doc(hassan.db,'retailerTags','forbidden-zic'),{name:'Test',createdBy:account.uid,createdAt:serverTimestamp()}),e=>e.code==='permission-denied');
 await assert.rejects(setDoc(doc(hassan.db,'settings','routeManagement'),{catalog:{areas:[],routes:[]},updatedBy:account.uid,updatedAt:serverTimestamp()}),e=>e.code==='permission-denied');
});

test('accounts can publish only their own server timestamp; only admin can view every last-online record',async()=>{
 const {recordAccountContact}=await presenceModule;
 const admin=await client(accounts.find(a=>a.role==='admin'));
 for(const account of accounts){const c=await client(account),ref=doc(c.db,'accountPresence',account.uid);cleanup.push('/accountPresence/'+account.uid);
  assert.equal(await recordAccountContact(c.db,account.uid,()=>true),true);
  const saved=await getDocFromServer(ref);assert.ok(saved.data().lastSeenAt.toMillis()>Date.now()-60000);
  await assert.rejects(setDoc(ref,{lastSeenAt:new Date('2020-01-01')}),e=>e.code==='permission-denied');
  await assert.rejects(setDoc(ref,{lastSeenAt:serverTimestamp(),name:'Forged'}),e=>e.code==='permission-denied');
  await assert.rejects(deleteDoc(ref),e=>e.code==='permission-denied');
  if(account.role!=='admin'){
   await assert.rejects(getDocsFromServer(collection(c.db,'accountPresence')),e=>e.code==='permission-denied');
   const other=doc(c.db,'accountPresence',admin.auth.currentUser.uid);await assert.rejects(getDocFromServer(other),e=>e.code==='permission-denied');await assert.rejects(setDoc(other,{lastSeenAt:serverTimestamp()}),e=>e.code==='permission-denied');
  }
 }
 assert.equal((await getDocsFromServer(collection(admin.db,'accountPresence'))).size,accounts.length);
 const anonymous=await client();await assert.rejects(getDocsFromServer(collection(anonymous.db,'accountPresence')),e=>e.code==='permission-denied');
});
test('failed server connections never queue contact timestamps; unmounted reporters leave the previous contact intact',async()=>{
 const {recordAccountContact}=await presenceModule;
 let reachable=true;
 const sockets=new Set();const disconnect=()=>{for(const socket of sockets)socket.destroy();};
 const proxy=createServer(socket=>{if(!reachable){socket.destroy();return;}const upstream=connectSocket(18080,'127.0.0.1');for(const connection of [socket,upstream]){sockets.add(connection);connection.on('error',()=>{});connection.on('close',()=>sockets.delete(connection));}socket.on('close',()=>upstream.destroy());upstream.on('close',()=>socket.destroy());socket.pipe(upstream);upstream.pipe(socket);});
 await new Promise(resolve=>proxy.listen(0,'127.0.0.1',resolve));
 let c;
 try{
  const account=accounts.find(a=>a.role==='salesman');c=await client(account,proxy.address().port);const ref=doc(c.db,'accountPresence',account.uid);cleanup.push('/accountPresence/'+account.uid);
  await recordAccountContact(c.db,account.uid,()=>true);const before=(await getDocFromServer(ref)).data().lastSeenAt;
  reachable=false;disconnect();await assert.rejects(recordAccountContact(c.db,account.uid,()=>true));
  const cached=await getDocFromCache(ref);assert.equal(cached.metadata.hasPendingWrites,false);
  reachable=true;const observer=await client(account),observed=doc(observer.db,'accountPresence',account.uid);assert.deepEqual((await getDocFromServer(observed)).data().lastSeenAt,before);
  assert.equal(await recordAccountContact(c.db,account.uid,()=>false),false);assert.deepEqual((await getDocFromServer(observed)).data().lastSeenAt,before);
 }finally{if(c){clients.splice(clients.indexOf(c.app),1);await deleteApp(c.app);}disconnect();await new Promise(resolve=>proxy.close(resolve));}
});

test('approved accounts can read payment numbers with leading zeros but cannot change bank details',async()=>{
 const path='/settings/paymentDetails';cleanup.push(path);
 await owner(path,'PATCH',{fields:fields({numbers:{'albaraka-ct':'0012345678901'}})});
 for(const account of accounts){const c=await client(account),ref=doc(c.db,'settings','paymentDetails');assert.equal((await getDocFromServer(ref)).data().numbers['albaraka-ct'],'0012345678901');await assert.rejects(setDoc(ref,{numbers:{'albaraka-ct':'9999999999999'}}),e=>e.code==='permission-denied');}
 const anonymous=await client();await assert.rejects(getDocFromServer(doc(anonymous.db,'settings','paymentDetails')),e=>e.code==='permission-denied');
});
