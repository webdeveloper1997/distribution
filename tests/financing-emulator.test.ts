import {setDoc,updateDoc,deleteDoc,writeBatch} from '../lib/firestore';
import {test,after} from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {initializeApp,deleteApp,type FirebaseApp} from 'firebase/app';import {initializeAuth,inMemoryPersistence,connectAuthEmulator,signInWithEmailAndPassword} from 'firebase/auth';
import {initializeFirestore,memoryLocalCache,connectFirestoreEmulator,doc,collection,query,where,getDocFromServer,getDocsFromServer,serverTimestamp,type Firestore} from 'firebase/firestore';
import {seedLocalAccounts,localProject,fields} from '../scripts/seed-local-auth.mjs';import {createFinance,payFinance,editFinance} from '../lib/financing-writes';import type {FinanceAccount} from '../lib/financing';import {today} from '../lib/ledger';
const root=`http://127.0.0.1:18080/v1/projects/${localProject}/databases/(default)/documents`,prefix='finance-'+randomUUID(),accounts=seedLocalAccounts(),apps:FirebaseApp[]=[],paths=new Set<string>(),originals=new Map<string,any>();
async function owner(path:string,method='GET',body?:unknown){const r=await fetch(root+'/'+path,{method,headers:{Authorization:'Bearer owner','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});if(r.status===404)return null;const data=await r.json();if(!r.ok)throw Error(JSON.stringify(data));return data;}
async function client(role='admin'){const a=(await accounts).find(a=>a.role===role)!,app=initializeApp({projectId:localProject,apiKey:'demo'},prefix+randomUUID());apps.push(app);const auth=initializeAuth(app,{persistence:inMemoryPersistence});connectAuthEmulator(auth,'http://127.0.0.1:19099',{disableWarnings:true});const db=initializeFirestore(app,{localCache:memoryLocalCache()});connectFirestoreEmulator(db,'127.0.0.1',18080);await signInWithEmailAndPassword(auth,a.email,a.password);return{db,uid:a.uid};}
async function cash(id:string,balance:number){const path='cashAccounts/'+id;if(!originals.has(path))originals.set(path,await owner(path));await owner(path,'PATCH',{fields:fields({balance,pending:0,openingSet:true})});}
function input(changes:Partial<FinanceAccount>={}):FinanceAccount{const id=prefix+'-'+randomUUID();paths.add('financeAccounts/'+id);paths.add('financeEntries/0000000000000-opening-'+id);paths.add('cashMovements/0000000000000-opening-'+id);return{id,group:'family',direction:'payable',name:'Fixture lender',kind:'loan',phone:'',instructions:'',reference:'PO test',issueDate:today(),maturityDate:'',days:0,principalPaisa:100000,profitPaisa:5000,totalDuePaisa:105000,paidPaisa:0,outstandingPaisa:105000,oldPrincipalPaisa:null,oldProfitPaisa:null,oldTotalPaisa:null,sourceJson:'',version:1,lastEntryId:'',createdBy:'',createdAt:'',updatedBy:'',updatedAt:'',...changes};}
function payment(amount:number,account:'cash'|'albaraka-ct'='cash'){const id=prefix+'-payment-'+randomUUID();paths.add('financeEntries/'+id);paths.add('cashMovements/'+id);return{id,amount,account,date:today(),note:'Fixture actual payment'};}
async function read(db:Firestore,path:string){const s=await getDocFromServer(doc(db,path));return{id:s.id,...s.data()} as any;}
const denied=(e:any)=>e.code==='permission-denied';
after(async()=>{for(const path of paths)await owner(path,'DELETE');for(const[path,value]of originals)if(value)await owner(path,'PATCH',{fields:value.fields});else await owner(path,'DELETE');for(const app of apps)await deleteApp(app);});
test('import-style opening balances do not move money; new borrowing credits only principal',async()=>{for(const role of ['admin']){const c=await client(role);await cash('cash',1000000);const opening=input();await createFinance(c.db,c.uid,opening,'');assert.equal((await read(c.db,'cashAccounts/cash')).balance,1000000);assert.equal((await read(c.db,'financeAccounts/'+opening.id)).outstandingPaisa,105000);const funding=input();await createFinance(c.db,c.uid,funding,'cash');assert.equal((await read(c.db,'cashAccounts/cash')).balance,1100000);assert.equal((await read(c.db,'financeAccounts/'+funding.id)).outstandingPaisa,105000);await assert.rejects(createFinance(c.db,c.uid,funding,'cash'),/already/);assert.equal((await read(c.db,'cashAccounts/cash')).balance,1100000);}});
test('partial repayments are atomic, stale-safe, immutable and idempotent after retry',async()=>{const c=await client();await cash('cash',200000);const a=input();await createFinance(c.db,c.uid,a,'');const current=await read(c.db,'financeAccounts/'+a.id),p=payment(30000);await payFinance(c.db,c.uid,current,p);await payFinance(c.db,c.uid,current,p);assert.equal((await read(c.db,'cashAccounts/cash')).balance,170000);const updated=await read(c.db,'financeAccounts/'+a.id);assert.equal(updated.outstandingPaisa,75000);assert.equal(updated.paidPaisa,30000);await assert.rejects(payFinance(c.db,c.uid,current,payment(1000)),/changed/);await assert.rejects(updateDoc(doc(c.db,'financeEntries',p.id),{amount:1}),denied);await assert.rejects(deleteDoc(doc(c.db,'financeEntries',p.id)),denied);await assert.rejects(updateDoc(doc(c.db,'cashAccounts','cash'),{balance:180000,operationKind:'finance',operationId:p.id}),denied);});
test('Asif-style receivables credit the selected account instead of creating a payable',async()=>{const c=await client('admin');await cash('albaraka-ct',500000);const a=input({name:'Fixture receivable',direction:'receivable',kind:'investment',profitPaisa:0,totalDuePaisa:100000,outstandingPaisa:100000,issueDate:''});await createFinance(c.db,c.uid,a,'');const p=payment(25000,'albaraka-ct');await payFinance(c.db,c.uid,await read(c.db,'financeAccounts/'+a.id),p);assert.equal((await read(c.db,'cashAccounts/albaraka-ct')).balance,525000);assert.equal((await read(c.db,'financeAccounts/'+a.id)).outstandingPaisa,75000);assert.equal((await read(c.db,'financeEntries/'+p.id)).kind,'collection');});
test('Albaraka bank debits require confirmed funds and never reduce a vendor balance',async()=>{const c=await client();await cash('albaraka-ct',1000);const a=input({group:'bank',kind:'murabaha'});await createFinance(c.db,c.uid,a,'');const current=await read(c.db,'financeAccounts/'+a.id);await assert.rejects(payFinance(c.db,c.uid,current,payment(5000,'albaraka-ct')),/insufficient/);await assert.rejects(payFinance(c.db,c.uid,current,payment(500,'cash')),/main Albaraka/);assert.equal((await read(c.db,'financeAccounts/'+a.id)).outstandingPaisa,105000);await cash('albaraka-ct',200000);await payFinance(c.db,c.uid,current,payment(105000,'albaraka-ct'));assert.equal((await read(c.db,'cashAccounts/albaraka-ct')).balance,95000);assert.equal((await read(c.db,'financeAccounts/'+a.id)).outstandingPaisa,0);});
test('classification/details edits preserve balances and audit previous values',async()=>{const c=await client();const a=input({kind:'unclassified'});await createFinance(c.db,c.uid,a,'');const current=await read(c.db,'financeAccounts/'+a.id);await editFinance(c.db,c.uid,current,{name:'Fixture updated',kind:'investment',phone:'03000000000',instructions:'Bank transfer only'});const next=await read(c.db,'financeAccounts/'+a.id);assert.equal(next.outstandingPaisa,105000);assert.equal(next.revisions[0].kind,'unclassified');await assert.rejects(updateDoc(doc(c.db,'financeAccounts',a.id),{totalDuePaisa:1,outstandingPaisa:1}),denied);});
test('staff cannot read family/bank balances, histories, imports or create transactions',async()=>{const c=await client(),a=input();await createFinance(c.db,c.uid,a,'');for(const role of ['salesman','zic-salesperson']){const staff=await client(role);for(const table of ['financeAccounts','financeEntries','financingImports'])await assert.rejects(getDocsFromServer(collection(staff.db,table)),denied);await assert.rejects(getDocFromServer(doc(staff.db,'financeAccounts',a.id)),denied);await assert.rejects(getDocFromServer(doc(staff.db,'financeEntries','0000000000000-opening-'+a.id)),denied);await assert.rejects(createFinance(staff.db,staff.uid,input(),''),/Only admin/);await assert.rejects(setDoc(doc(staff.db,'financeAccounts',prefix+'-forged'),a),denied);}});

test('only admin can create and see assets',async()=>{
 const admin=await client(),path='assets/'+prefix;
 paths.add(path);
 const asset={name:'Fixture equipment',worthPaisa:50000,createdBy:admin.uid,createdAt:serverTimestamp()};
 await setDoc(doc(admin.db,path),asset);
 assert.equal((await read(admin.db,path)).worthPaisa,50000);
 for(const role of ['accountant','salesman','zic-salesperson']){
  const other=await client(role);
  await assert.rejects(getDocFromServer(doc(other.db,path)),denied);
  await assert.rejects(getDocsFromServer(collection(other.db,'assets')),denied);
  await assert.rejects(setDoc(doc(other.db,path+'-'+role),{...asset,createdBy:other.uid}),denied);
 }
 await assert.rejects(setDoc(doc(admin.db,path+'-invalid'),{...asset,worthPaisa:-1}),denied);
});

test('admin offsets linked balances atomically with retries, stale previews, role and edit restrictions',async()=>{
 const {linkParties,postOffset,previewOffset,linkedKeys}=await import('../lib/party-offset-writes');
 const {pairId}=await import('../lib/party-offset');
 const c=await client('admin'),profile={uid:c.uid,name:'Muhammad',email:'accountant@example.test',active:true,role:'admin'} as const;
 const a={kind:'customer',id:prefix+'-buyer',name:'Demo buyer'} as const,b={kind:'vendor',id:prefix+'-supplier',name:'Demo supplier'} as const,r={kind:'retailer',id:prefix+'-shop',name:'Demo shop'} as const;
 async function fixture(path:string,data:Record<string,unknown>){paths.add(path);await owner(path,'PATCH',{fields:fields(data)});}
 const ledger={opening:[50000000,0,0,0],asOf:today(),phone:'',notes:'',location:'',area:'',source:'manual'};
 await fixture('retailers/'+a.id,{...ledger,name:a.name,accountType:'customer'});
 await fixture('retailers/'+r.id,{...ledger,name:r.name,opening:[-10000,0,0,0]});
 await fixture('vendors/'+b.id,{name:b.name,phone:'',contacts:[],balancePaisa:1700000,version:1,deleted:false});
 for(const peer of [b,r]){
  paths.add('partyLinks/'+pairId(a,peer));
  await linkParties(c.db,profile,peer,a);
  await linkParties(c.db,profile,a,peer);
  assert.ok((await linkedKeys(c.db,peer)).includes('customer:'+a.id));
  const prev=await previewOffset(c.db,peer,a),stale=await previewOffset(c.db,a,peer),amount=peer.kind==='vendor'?1700000:10000;
  for(const path of ['partyOffsets/'+prev.id,'entries/'+prev.id,peer.kind==='vendor'?'vendorEntries/'+prev.id:'entries/'+prev.id+'-peer'])paths.add(path);
  await assert.rejects(postOffset(c.db,profile,prev,amount+1));
  await postOffset(c.db,profile,prev,amount);
  await postOffset(c.db,profile,prev,amount);
  await assert.rejects(postOffset(c.db,profile,stale,1),/changed/i);
  const refreshed=await previewOffset(c.db,peer,a);assert.equal(refreshed.one.net,prev.one.net-amount);assert.equal(Math.abs(refreshed.two.net),0);
  assert.equal(await owner('cashMovements/'+prev.id),null);
  await assert.rejects(updateDoc(doc(c.db,'entries',prev.id),{amount:1}),denied);
  const staff=await client('salesman');await assert.rejects(getDocFromServer(doc(staff.db,'partyOffsets',prev.id)),denied);await assert.rejects(linkedKeys(staff.db,peer),denied);
 }
});

test('vendor adjustments require a reason and post once with an atomic balance change',async()=>{
 const {adjustVendorBalance}=await import('../lib/vendor-writes'),c=await client('admin'),id=prefix+'-adjustable';
 const path='vendors/'+id;paths.add(path);const vendor={id,name:'Fixture supplier',phone:'',contacts:[],version:1,balancePaisa:80000,deleted:false};
 await owner(path,'PATCH',{fields:fields(vendor)});
 const input={id:prefix+'-adjustment',date:today(),amount:-90000,reason:'Supplier balance reconciliation'};paths.add('vendorEntries/'+input.id);
 await assert.rejects(adjustVendorBalance(c.db,c.uid,vendor,{...input,reason:'  '}),/reason/);
 await adjustVendorBalance(c.db,c.uid,vendor,input);await adjustVendorBalance(c.db,c.uid,vendor,input);
 const updated=await read(c.db,path),row=await read(c.db,'vendorEntries/'+input.id);
 assert.equal(updated.version,2);assert.equal(updated.balancePaisa,-10000);assert.equal(row.balanceBefore,80000);assert.equal(row.balanceAfter,-10000);assert.equal(row.note,input.reason);
 assert.equal(await owner('cashMovements/'+input.id),null);
 await assert.rejects(adjustVendorBalance(c.db,c.uid,vendor,{...input,id:prefix+'-stale'}),/changed/);
 await assert.rejects(updateDoc(doc(c.db,'vendorEntries',input.id),{note:'Changed'}),denied);
 for(const role of ['accountant','salesman']){
  const actor=await client(role),batch=writeBatch(actor.db),entryId=prefix+'-invalid-'+role;paths.add('vendorEntries/'+entryId);
  batch.set(doc(actor.db,'vendorEntries',entryId),{vendorId:id,kind:'adjustment',amount:100,date:today(),note:role==='accountant'?'  ':'Reason',balanceBefore:-10000,balanceAfter:-9900,createdBy:actor.uid,createdName:role==='accountant'?'Imran':'Tajammul',createdAt:serverTimestamp()});
  batch.update(doc(actor.db,path),{balancePaisa:-9900,lastEntryId:entryId,version:3,updatedBy:actor.uid,updatedAt:serverTimestamp()});
  await assert.rejects(batch.commit(),denied);
 }
});
test('family balance-only payment and further borrowing leave cash untouched',async()=>{
 const c=await client(),a=input();
 await cash('cash',100);
 await createFinance(c.db,c.uid,a,'');
 const account=()=>read(c.db,'financeAccounts/'+a.id);
 const pay={...payment(105000),account:'' as const};
 await payFinance(c.db,c.uid,await account(),pay);
 const settled=await account();
 assert.equal(settled.outstandingPaisa,0);
 const loan={...payment(25000),account:'' as const,increase:true};
 await payFinance(c.db,c.uid,settled,loan);
 await payFinance(c.db,c.uid,settled,loan);
 const next=await account();
 assert.deepEqual([next.principalPaisa,next.totalDuePaisa,next.paidPaisa,next.outstandingPaisa],[125000,130000,105000,25000]);
 assert.equal((await read(c.db,'cashAccounts/cash')).balance,100);
 for(const entry of [pay,loan]){
  assert.equal(await owner('cashMovements/'+entry.id),null);
  assert.equal((await read(c.db,'financeEntries/'+entry.id)).account,'');
 }
});
test('accountant can read bank financing but cannot read or create family records',async()=>{
 const admin=await client(),c=await client('accountant'),a=input();
 for(const table of ['financeAccounts','financeEntries'])await assert.rejects(getDocsFromServer(collection(c.db,table)),denied);
 await createFinance(admin.db,admin.uid,a,'');
 await assert.rejects(read(c.db,'financeAccounts/'+a.id),denied);
 await assert.rejects(read(c.db,'financeEntries/0000000000000-opening-'+a.id),denied);
 await assert.rejects(createFinance(c.db,c.uid,input(),''),denied);
 const bank=input({group:'bank',kind:'murabaha'});
 await assert.rejects(createFinance(c.db,c.uid,bank,''),denied);await createFinance(admin.db,admin.uid,bank,'');
 await cash('albaraka-ct',5000);
 await assert.rejects(payFinance(c.db,c.uid,await read(c.db,'financeAccounts/'+bank.id),payment(100,'albaraka-ct')),denied);
 await payFinance(admin.db,admin.uid,await read(c.db,'financeAccounts/'+bank.id),payment(100,'albaraka-ct'));
 for(const [table,key,val] of [['financeAccounts','group','bank'],['financeEntries','financeId',bank.id]]){
  assert.ok((await getDocsFromServer(query(collection(c.db,table),where(key,'==',val)))).size);
 }
});
test('only admin sets incentive rules, managers can view operations and stale versions fail',async()=>{
 const a=await client(),c=await client('accountant'),s=await client('salesman'),z=await client('zic-salesperson');
 const plan='analyticsPlans/'+prefix,op='analyticsPlans/op-'+prefix;
 paths.add(plan);paths.add(op);
 const save=(actor:typeof a,path:string,version=1)=>setDoc(doc(actor.db,path),{body:'{}',version,by:actor.uid,at:serverTimestamp()});
 await assert.rejects(save(c,plan),denied);
 await assert.rejects(save(c,op),denied);await save(a,op);
 await save(a,plan);await assert.rejects(save(a,op),denied);
 await assert.rejects(save(c,op),denied);
 await save(a,op,2);
 for(const actor of [s,z]){
  await assert.rejects(read(actor.db,plan),denied);
  await assert.rejects(save(actor,op,3),denied);
 }
 await assert.rejects(deleteDoc(doc(c.db,op)),denied);
});

test('asset edits, sale deposits and off-account sales are admin-only and stale-safe',async()=>{
 const {changeAsset}=await import('../lib/asset-writes');
 const {db,uid}=await client(),other=await client('accountant');
 await cash('albaraka-ct',100000);
 for(const account of ['albaraka-ct',''] as const){
  const id=prefix+'-asset-'+account,path='assets/'+id,ref=doc(db,path);
  paths.add(path);paths.add('cashMovements/asset-'+id);
  await setDoc(ref,{name:'Vehicle',worthPaisa:50000,createdBy:uid,createdAt:serverTimestamp()});
  const old=await read(db,path);
  await assert.rejects(updateDoc(doc(other.db,path),{name:'Other',updatedBy:other.uid,updatedAt:serverTimestamp(),version:1}),denied);
  await changeAsset(db,uid,old,{kind:'edit',name:'Truck',worthPaisa:55000});
  const edited=await read(db,path);
  assert.equal(edited.name,'Truck');
  const sale={kind:'sell',amount:45000,account} as const;
  await assert.rejects(changeAsset(db,uid,old,sale),/changed/);
  await assert.rejects(updateDoc(ref,{worthPaisa:0,version:2,updatedBy:uid,updatedAt:serverTimestamp(),sale:{previous:55000,amount:45000,date:today(),account:'albaraka-ct'}}),denied);
  await changeAsset(db,uid,edited,sale);
  const sold=await read(db,path);
  assert.deepEqual([sold.worthPaisa,sold.sale.previous,sold.sale.amount],[0,55000,45000]);
  await assert.rejects(changeAsset(db,uid,edited,sale),/changed/);
  await assert.rejects(updateDoc(ref,{worthPaisa:100,version:3,updatedBy:uid,updatedAt:serverTimestamp()}),denied);
  assert.equal((await read(db,'cashAccounts/albaraka-ct')).balance,145000);
  assert.equal(!!await owner('cashMovements/asset-'+id),!!account);
 }
});
