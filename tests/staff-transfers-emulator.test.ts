import {updateDoc,deleteDoc,setDoc,writeBatch} from '../lib/firestore';
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {initializeApp,deleteApp,type FirebaseApp} from 'firebase/app';
import {initializeAuth,inMemoryPersistence,connectAuthEmulator,signInWithEmailAndPassword} from 'firebase/auth';
import {initializeFirestore,memoryLocalCache,connectFirestoreEmulator,doc,getDocFromServer,getDocsFromServer,collection,query,where,orderBy,documentId,serverTimestamp,type Firestore} from 'firebase/firestore';
import {seedLocalAccounts,localProject,fields} from '../scripts/seed-local-auth.mjs';
import {confirmWalletDeposit,writeStaffTransfer} from '../lib/staff-transfer-writes';
import {today,addDays} from '../lib/ledger';
import type {StaffTransfer,TransferInput} from '../lib/staff-transfers';
import type {AccountProfile,AccountRole} from '../lib/account-access';
const root='http://127.0.0.1:18080/v1/projects/'+localProject+'/databases/(default)/documents',prefix='handover-test-'+randomUUID(),apps:FirebaseApp[]=[],paths=new Set<string>(),backups=new Map<string,any>();
const accounts=seedLocalAccounts(),clients=new Map<AccountRole,Promise<{db:Firestore;profile:AccountProfile}>>();
const denied=(e:unknown)=>(e as {code?:string}).code==='permission-denied';
async function owner(path:string,method='GET',body?:unknown){const response=await fetch(root+path,{method,headers:{Authorization:'Bearer owner','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});if(response.status===404)return null;const data=await response.json();if(!response.ok)throw Error(JSON.stringify(data));return data;}
async function client(role:AccountRole){
 if(!clients.has(role))clients.set(role,(async()=>{
  const account=(await accounts).find(a=>a.role===role)!,app=initializeApp({projectId:localProject,apiKey:'demo-recovery-api-key'},prefix+randomUUID());apps.push(app);
  const auth=initializeAuth(app,{persistence:inMemoryPersistence});connectAuthEmulator(auth,'http://127.0.0.1:19099',{disableWarnings:true});
  const db=initializeFirestore(app,{localCache:memoryLocalCache()});connectFirestoreEmulator(db,'127.0.0.1',18080);await signInWithEmailAndPassword(auth,account.email,account.password);
  return {db,profile:{uid:account.uid,email:account.email,name:account.name,role,active:true}};
 })());return clients.get(role)!;
}
async function seed(path:string,data:unknown){if(!backups.has(path))backups.set(path,await owner('/'+path));await owner('/'+path,'PATCH',{fields:fields(data)});}
async function read(db:Firestore,path:string){const result=await getDocFromServer(doc(db,...path.split('/') as [string,string]));if(!result.exists())throw Error('Missing fixture '+path);return result.data()!;}
async function fixture(){
 const [h,t,i,a]=await Promise.all([client('zic-salesperson'),client('salesman'),client('accountant'),client('admin')]);
 await seed('staffCashAccounts/'+h.profile.uid,{balance:100000,pending:20000});
 await seed('staffCashAccounts/'+t.profile.uid,{balance:10000,pending:0});
 await seed('cashAccounts/cash',{balance:100000,pending:0,openingSet:true});
 const id=prefix+'-'+randomUUID();paths.add('staffCashTransfers/'+id);
 const input:TransferInput={recipientId:t.profile.uid,recipientName:t.profile.name,recipientKind:'staff',amount:30000,date:today(),note:''};
 return {h,t,i,a,id,input};
}
async function current(c:Awaited<ReturnType<typeof fixture>>){return {...await read(c.a.db,'staffCashTransfers/'+c.id),id:c.id} as StaffTransfer;}
async function events(c:Awaited<ReturnType<typeof fixture>>,db=c.a.db){return (await getDocsFromServer(query(collection(db,'staffTransferEvents'),where('transferId','==',c.id),orderBy(documentId())))).docs.map(d=>({id:d.id,...d.data()}));}
after(async()=>{
 for(const table of ['staffTransferEvents','cashHandovers','cashMovements']){
  const response=await owner(':runQuery','POST',{structuredQuery:{from:[{collectionId:table}]}});
  for(const row of response??[])if(row.document?.fields.transferId?.stringValue?.startsWith(prefix))await owner('/'+table+'/'+row.document.name.split('/').at(-1),'DELETE');
 }
 for(const path of paths)await owner('/'+path,'DELETE');
 for(const [path,before] of backups)await owner('/'+path,before?'PATCH':'DELETE',before?{fields:before.fields}:undefined);
 for(const app of apps)await deleteApp(app);
});
test('Hassan can edit a pending handover and Tajammul explicitly receives it into staff cash',async()=>{
 const c=await fixture();await writeStaffTransfer(c.h.db,c.h.profile,c.id,null,'save',c.input);
 assert.equal((await read(c.a.db,'staffCashAccounts/'+c.h.profile.uid)).handoverReserved,30000);
 assert.equal((await read(c.a.db,'staffCashAccounts/'+c.t.profile.uid)).balance,10000);
 await assert.rejects(read(c.t.db,'staffCashAccounts/'+c.h.profile.uid),denied);
 let row=await current(c);await writeStaffTransfer(c.h.db,c.h.profile,c.id,row,'save',{...c.input,amount:20000});
 row=await current(c);await writeStaffTransfer(c.t.db,c.t.profile,c.id,row,'receive');
 const received=await current(c);
 assert.equal(received.status,'received');assert.equal(received.receivedBy,c.t.profile.uid);assert.equal(received.receivedAmount,20000);assert.ok(received.receivedAt);
 const source=await read(c.a.db,'staffCashAccounts/'+c.h.profile.uid),target=await read(c.a.db,'staffCashAccounts/'+c.t.profile.uid);
 assert.equal(source.balance,80000);assert.equal(source.pending,20000);assert.equal(source.handoverReserved,0);assert.equal(target.balance,30000);
 assert.equal((await read(c.a.db,'cashAccounts/cash')).balance,100000);
 assert.equal((await events(c,c.h.db)).length,3);assert.equal((await events(c,c.t.db)).length,3);
 for(const actor of [c.h,c.t,c.i])await assert.rejects(writeStaffTransfer(actor.db,actor.profile,c.id,received,'save',{...c.input,amount:25000},'Change'),/Only admin/);
 await assert.rejects(updateDoc(doc(c.h.db,'staffCashTransfers',c.id),{amount:1,updatedAt:serverTimestamp()}),denied);
});
test('only the selected recipient can receive, and concurrent confirmations credit cash once',async()=>{
 const c=await fixture();await writeStaffTransfer(c.h.db,c.h.profile,c.id,null,'save',c.input);const row=await current(c);
 await assert.rejects(writeStaffTransfer(c.i.db,c.i.profile,c.id,row,'receive'),/selected recipient/);
 // Even a fully paired receipt cannot attribute the acknowledgement to someone else.
 const {id:_,...before}=row,stamp=serverTimestamp(),eventId=c.id+'-forged-receipt';
 const forged={...before,status:'received',version:2,recipientName:c.t.profile.name,receivedBy:c.h.profile.uid,receivedName:c.t.profile.name,receivedAmount:row.amount,receivedAt:stamp,updatedBy:c.t.profile.uid,updatedAt:stamp,lastEventId:eventId,lastActorName:c.t.profile.name};
 const batch=writeBatch(c.t.db);
 batch.set(doc(c.t.db,'staffCashTransfers',c.id),forged);
 batch.set(doc(c.t.db,'staffCashAccounts',c.h.profile.uid),{balance:70000,pending:20000,handoverReserved:0,operationKind:'staff-transfer',operationId:c.id,updatedBy:c.t.profile.uid,updatedAt:stamp});
 batch.set(doc(c.t.db,'staffCashAccounts',c.t.profile.uid),{balance:40000,pending:0,handoverReserved:0,operationKind:'staff-transfer',operationId:c.id,updatedBy:c.t.profile.uid,updatedAt:stamp});
 batch.set(doc(c.t.db,'staffTransferEvents',eventId),{transferId:c.id,version:2,action:'received',actorId:c.t.profile.uid,actorName:c.t.profile.name,actorRole:'salesman',reason:'',before,after:forged,createdAt:stamp});
 await assert.rejects(batch.commit(),denied);

 const result=await Promise.allSettled([writeStaffTransfer(c.t.db,c.t.profile,c.id,row,'receive'),writeStaffTransfer(c.t.db,c.t.profile,c.id,row,'receive')]);
 assert.equal(result.filter(r=>r.status==='fulfilled').length,1);assert.equal((await read(c.a.db,'staffCashAccounts/'+c.t.profile.uid)).balance,40000);
 assert.equal((await events(c)).length,2);
});
test('Imran receipt credits Cash in hand and DSR exactly once; admin corrections keep the acknowledgement and append accounting legs',async()=>{
 const c=await fixture(),input={...c.input,recipientId:c.i.profile.uid,recipientName:c.i.profile.name,recipientKind:'cash' as const};
 await writeStaffTransfer(c.h.db,c.h.profile,c.id,null,'save',input);let row=await current(c);
 assert.equal((await read(c.a.db,'cashAccounts/cash')).balance,100000);
 await writeStaffTransfer(c.i.db,c.i.profile,c.id,row,'receive');row=await current(c);
 assert.equal((await read(c.a.db,'cashAccounts/cash')).balance,130000);
 await writeStaffTransfer(c.a.db,c.a.profile,c.id,row,'save',{...input,amount:20000,date:addDays(today(),-1)},'Reconciled counted cash');
 const corrected=await current(c);assert.equal(corrected.amount,20000);assert.equal(corrected.receivedAmount,30000);assert.equal(corrected.receivedBy,c.i.profile.uid);
 assert.equal((await read(c.a.db,'cashAccounts/cash')).balance,120000);
 assert.equal((await read(c.a.db,'staffCashAccounts/'+c.h.profile.uid)).balance,80000);
 const handovers=(await getDocsFromServer(query(collection(c.a.db,'cashHandovers'),where('transferId','==',c.id)))).docs.map(d=>d.data());
 const movements=(await getDocsFromServer(query(collection(c.a.db,'cashMovements'),where('transferId','==',c.id)))).docs.map(d=>d.data());
 assert.equal(handovers.length,3);assert.equal(handovers.reduce((n,h)=>n+h.amount,0),20000);
 assert.equal(movements.reduce((n,m)=>n+(m.direction==='in'?m.amount:-m.amount),0),20000);
 const history=await events(c);assert.equal(history.length,3);assert.equal((history[2] as any).actorName,'Muhammad');assert.equal((history[2] as any).before.amount,30000);
 await assert.rejects(updateDoc(doc(c.a.db,'staffTransferEvents',history[1].id),{actorName:'Someone else'}),denied);
 await assert.rejects(deleteDoc(doc(c.a.db,'staffCashTransfers',c.id)),denied);
});
test('pending cancellation releases cash, and overlapping submissions cannot reserve the same funds twice',async()=>{
 const c=await fixture();await writeStaffTransfer(c.h.db,c.h.profile,c.id,null,'save',c.input);
 let row=await current(c);await writeStaffTransfer(c.h.db,c.h.profile,c.id,row,'cancel');
 assert.equal((await read(c.a.db,'staffCashAccounts/'+c.h.profile.uid)).handoverReserved,0);assert.equal((await read(c.a.db,'staffCashAccounts/'+c.h.profile.uid)).balance,100000);
 row=await current(c);await assert.rejects(writeStaffTransfer(c.t.db,c.t.profile,c.id,row,'receive'),/cancelled/);
 const ids=[prefix+'-'+randomUUID(),prefix+'-'+randomUUID()];ids.forEach(id=>paths.add('staffCashTransfers/'+id));
 const results=await Promise.allSettled(ids.map(id=>writeStaffTransfer(c.h.db,c.h.profile,id,null,'save',{...c.input,amount:70000})));
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal((await read(c.a.db,'staffCashAccounts/'+c.h.profile.uid)).handoverReserved,70000);
});
test('admin corrections cannot change the acknowledged recipient or spend unavailable recipient cash',async()=>{
 const c=await fixture();await writeStaffTransfer(c.h.db,c.h.profile,c.id,null,'save',c.input);await writeStaffTransfer(c.t.db,c.t.profile,c.id,await current(c),'receive');
 const row=await current(c);await assert.rejects(writeStaffTransfer(c.a.db,c.a.profile,c.id,row,'save',{...c.input,recipientId:c.i.profile.uid,recipientName:c.i.profile.name,recipientKind:'cash'},'Wrong recipient'),/cannot be changed/);
 await seed('staffCashAccounts/'+c.t.profile.uid,{balance:100,pending:0,handoverReserved:0});
 await assert.rejects(writeStaffTransfer(c.a.db,c.a.profile,c.id,row,'save',{...c.input,amount:100},'Count correction'),/Insufficient/);
 assert.equal((await current(c)).amount,30000);
 await assert.rejects(writeStaffTransfer(c.a.db,c.a.profile,prefix+'-forged',null,'save',c.input),/Only Hassan/);
 const other=(await accounts).find(a=>a.name==='Tariq')!;
 await assert.rejects(writeStaffTransfer(c.h.db,c.h.profile,prefix+'-wrong-target',null,'save',{...c.input,recipientId:other.uid,recipientName:'Tariq'}),/active Tajammul/);
});

test('split handover keeps wallet funds out of staff cash and credits the company once after admin confirmation',async()=>{
 const c=await fixture();
 const company='cashAccounts/muhammad-easypaisa';
 const proof={date:today(),reference:'SPLIT5000',amount:5000};
 await seed(company,{balance:1000,pending:0,openingSet:true});
 paths.add('cashMovements/wallet-bank-muhammad-easypaisa-SPLIT5000');
 await writeStaffTransfer(c.h.db,c.h.profile,c.id,null,'save',{...c.input,walletAmount:5000});
 const pending=await current(c);
 assert.equal((await read(c.a.db,'staffCashAccounts/'+c.h.profile.uid)).handoverReserved,30000);
 await assert.rejects(confirmWalletDeposit(c.a.db,c.a.profile.uid,pending,'muhammad-easypaisa',proof));
 await writeStaffTransfer(c.t.db,c.t.profile,c.id,pending,'receive');
 const received=await current(c);
 assert.equal((await read(c.a.db,'staffCashAccounts/'+c.h.profile.uid)).balance,70000);
 assert.equal((await read(c.a.db,'staffCashAccounts/'+c.t.profile.uid)).balance,35000);
 assert.equal((await read(c.a.db,company)).balance,1000);
 const request={walletRequestedAccount:'muhammad-easypaisa',walletRequestedAt:serverTimestamp()};
 await assert.rejects(updateDoc(doc(c.h.db,'staffCashTransfers',c.id),request),denied);
 await updateDoc(doc(c.t.db,'staffCashTransfers',c.id),request);
 await assert.rejects(updateDoc(doc(c.t.db,'staffCashTransfers',c.id),request),denied);
 assert.equal((await read(c.a.db,company)).balance,1000);

 await assert.rejects(updateDoc(doc(c.t.db,'staffCashTransfers',c.id),{walletDeposit:'muhammad-easypaisa',walletDepositAt:serverTimestamp()}),denied);
 await assert.rejects(updateDoc(doc(c.a.db,'staffCashTransfers',c.id),{walletDeposit:'muhammad-easypaisa',walletDepositAt:serverTimestamp()}),denied);
 await confirmWalletDeposit(c.a.db,c.a.profile.uid,received,'muhammad-easypaisa',proof);
 assert.equal((await current(c)).walletDeposit,'muhammad-easypaisa');
 assert.equal((await read(c.a.db,company)).balance,6000);
 await assert.rejects(confirmWalletDeposit(c.a.db,c.a.profile.uid,received,'muhammad-easypaisa',proof));
});

test('admin cannot submit a handover on behalf of Hassan',async()=>{
 const c=await fixture();
 await assert.rejects(writeStaffTransfer(c.a.db,c.a.profile,c.id,null,'save',{...c.input,walletAmount:5000}),/Only Hassan/);
});

test('wallet recovery can be deposited before retailer approval without double counting',async()=>{
 const {reviewEntry}=await import('../lib/review-entry');
 const {confirmRecoveryDeposit}=await import('../lib/wallet-recovery');
 const c=await fixture(),id=c.id+'-recovery',retailer=c.id+'-retailer';
 await seed('retailers/'+retailer,{name:'Wallet recovery test',asOf:today(),opening:[50000,0,0,0],phone:'',location:'',area:'',source:'manual'});
 await seed('cashAccounts/muhammad-easypaisa',{balance:1000,pending:0});
 const proof={date:today(),reference:'REC5000',amount:5000};
 for(const p of ['entries/'+id,'walletRecoveryDeposits/'+id,'cashMovements/wallet-bank-muhammad-easypaisa-REC5000'])paths.add(p);
 const entry={retailerId:retailer,amount:5000,type:'recovery' as const,walletReceipt:true as const,note:'',date:today(),dueDate:'',createdAt:new Date().toISOString(),createdBy:c.h.profile.uid,createdRole:'zic-salesperson' as const,status:'pending' as const};
 const batch=writeBatch(c.h.db);
 batch.set(doc(c.h.db,'entries',id),entry);
 batch.update(doc(c.h.db,'retailers',retailer),{ledgerUpdatedAt:serverTimestamp()});
 await batch.commit();
 const request={owner:c.h.profile.uid,amount:5000,account:'muhammad-easypaisa',requestedAt:serverTimestamp()};
 const ref=doc(c.h.db,'walletRecoveryDeposits',id);
 await assert.rejects(setDoc(ref,{...request,amount:5001}),denied);
 await setDoc(ref,request);
 await assert.rejects(confirmRecoveryDeposit(c.a.db,c.a.profile.uid,id,{...proof,amount:4999}),/differs/);
 await updateDoc(doc(c.a.db,'walletRecoveryDeposits',id),{rejectedAt:serverTimestamp()});
 await assert.rejects(confirmRecoveryDeposit(c.a.db,c.a.profile.uid,id,proof));
 await setDoc(ref,request);
 assert.equal((await read(c.a.db,'staffCashAccounts/'+c.h.profile.uid)).balance,100000);
 assert.equal((await read(c.a.db,'cashAccounts/muhammad-easypaisa')).balance,1000);
 await confirmRecoveryDeposit(c.a.db,c.a.profile.uid,id,proof);
 await assert.rejects(confirmRecoveryDeposit(c.a.db,c.a.profile.uid,id,proof));
 assert.equal((await read(c.a.db,'cashAccounts/muhammad-easypaisa')).balance,6000);
 assert.equal((await read(c.a.db,'entries/'+id)).status,'pending');
 await reviewEntry(c.a.db,c.a.profile.uid,{...entry,id},'approved');
 assert.equal((await read(c.a.db,'entries/'+id)).amount,5000);
 assert.equal((await read(c.a.db,'cashAccounts/muhammad-easypaisa')).balance,6000);
});

test('accountant can request deposit before their wallet recovery is approved',async()=>{
 const {enqueue}=await import('../lib/approval-writes');
 const {confirmRecoveryDeposit}=await import('../lib/wallet-recovery');
 const c=await fixture(),id=c.id+'-imran';
 await seed('cashAccounts/muhammad-easypaisa',{balance:1000,pending:0});
 const proof={date:today(),reference:'IMR5000',amount:5000};
 for(const p of ['approvalRequests/'+id,'walletRecoveryDeposits/'+id,'cashMovements/wallet-bank-muhammad-easypaisa-IMR5000'])paths.add(p);
 await enqueue(c.i.db,c.i.profile.uid,{kind:'ledger',rows:[{id,retailerId:'test-retailer',type:'recovery',walletReceipt:true,amount:5000,date:today(),dueDate:'',createdAt:new Date().toISOString(),note:''}]});
 const ref=doc(c.i.db,'walletRecoveryDeposits',id),request={owner:c.i.profile.uid,account:'muhammad-easypaisa',requestedAt:serverTimestamp()};
 await assert.rejects(setDoc(ref,{...request,amount:9000}),denied);
 await setDoc(ref,{...request,amount:5000});
 assert.equal((await read(c.a.db,'approvalRequests/'+id)).status,'pending');
 await confirmRecoveryDeposit(c.a.db,c.a.profile.uid,id,proof);
 const duplicate=id+'-duplicate';
 paths.add('approvalRequests/'+duplicate);paths.add('walletRecoveryDeposits/'+duplicate);
 await enqueue(c.i.db,c.i.profile.uid,{kind:'ledger',rows:[{id:duplicate,retailerId:'test-retailer',type:'recovery',walletReceipt:true,amount:5000,date:today(),dueDate:'',createdAt:new Date().toISOString(),note:''}]});
 await setDoc(doc(c.i.db,'walletRecoveryDeposits',duplicate),{...request,amount:5000});
 await assert.rejects(confirmRecoveryDeposit(c.a.db,c.a.profile.uid,duplicate,{...proof,reference:'imr-5000'}),/reference is already used/);
 assert.equal((await read(c.a.db,'cashAccounts/muhammad-easypaisa')).balance,6000);
 assert.equal((await read(c.a.db,'approvalRequests/'+id)).status,'pending');
});
