import {writeBatch,updateDoc,setDoc,deleteDoc} from '../lib/firestore';
import 'fake-indexeddb/auto';
import {enqueue,decide} from '../lib/approval-writes';
import type {Approval} from '../lib/approval';
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {initializeApp,deleteApp,type FirebaseApp} from 'firebase/app';
import {initializeAuth,inMemoryPersistence,connectAuthEmulator,signInWithEmailAndPassword} from 'firebase/auth';
import {initializeFirestore,memoryLocalCache,connectFirestoreEmulator,doc,getDocFromServer,getDocsFromServer,collection,serverTimestamp,setLogLevel,type Firestore} from 'firebase/firestore';
import {seedLocalAccounts,localProject,fields} from '../scripts/seed-local-auth.mjs';
import {scopeTestDatabase,doc as businessDoc,collection as businessCollection} from '../lib/firestore';
import {openTestWorkspace,changeTestRole,clearOldTestRun} from '../lib/test-workspace';
import {reserveNumberRange} from '../lib/number-ranges';
import {shortDocumentNumber} from '../lib/document-numbers';
import {makeCustomer} from '../lib/customers';
import {testPrefix,testFixtures} from '../lib/test-workspace-model';
import {saveStockSale,type BalanceContext} from '../lib/trade-writes';
import {saveVendor,setVendorOpeningBalance,vendorTransaction,type Vendor} from '../lib/vendor-writes';
import {transferCash,appendReceiptAccounts} from '../lib/cash-account-writes';
import {reviewEntry} from '../lib/review-entry';
import {makeTradeLine,documentNumber} from '../lib/stock-trade';
import {encodeEntry,decodeEntry} from '../lib/entry-document';
import {ledgerVersion} from '../lib/ledger-sync';
import {today,type Entry} from '../lib/ledger';
const apps:FirebaseApp[]=[],accounts=seedLocalAccounts(),root=`http://127.0.0.1:18080/v1/projects/${localProject}/databases/(default)/documents`;setLogLevel('silent');
const denied=(error:unknown)=>(error as {code?:string}).code==='permission-denied';
async function owner(path:string,method='GET',data?:unknown){const response=await fetch(root+'/'+path,{method,headers:{Authorization:'Bearer owner','Content-Type':'application/json'},...(data?{body:JSON.stringify({fields:fields(data)})}:{})});if(response.status===404)return null;const result=await response.json();if(!response.ok)throw Error(JSON.stringify(result));return result;}
async function client(role='admin'){const account=(await accounts).find(a=>a.role===role)!,app=initializeApp({projectId:localProject,apiKey:'demo-recovery-api-key'},'workspace-'+randomUUID());apps.push(app);const auth=initializeAuth(app,{persistence:inMemoryPersistence});connectAuthEmulator(auth,'http://127.0.0.1:19099',{disableWarnings:true});const db=initializeFirestore(app,{localCache:memoryLocalCache()});connectFirestoreEmulator(db,'127.0.0.1',18080);await signInWithEmailAndPassword(auth,account.email,account.password);return {db,uid:account.uid};}
async function fixture(){const c=await client(),workspace=await openTestWorkspace(c.db,c.uid,true),location={uid:c.uid,run:workspace.run};scopeTestDatabase(c.db,location);return {...c,...location,prefix:testPrefix(location)};}
async function read(c:{db:Firestore;prefix:string},path:string){return (await getDocFromServer(doc(c.db,c.prefix+'/'+path))).data()!;}
async function context(c:Awaited<ReturnType<typeof fixture>>,before=100000):Promise<BalanceContext>{const r=await read(c,'retailers/test-retailer');return {before,checks:[{id:'test-retailer',version:ledgerVersion(r.ledgerUpdatedAt)}]};}
function invoice():Entry{const id=randomUUID(),line=makeTradeLine({productId:'test-product',name:'Test Oil 1L',volumeMl:1000,piecesPerCarton:12,quantityPieces:2,priceBasis:'piece',pricePaisa:75000});return {id,type:'sale',retailerId:'test-retailer',amount:line.amount,items:[line],number:documentNumber('sale',id,today()),date:today(),createdAt:new Date().toISOString(),note:'',dueDate:''};}
after(async()=>{for(const app of apps)await deleteApp(app);});
test('scoped capture commits bind the real admin to the current practice generation',async()=>{
 const c=await fixture(),ref=businessDoc(c.db,'retailerTags','capture-context');
 await setDoc(ref,{name:'Capture context',createdBy:c.uid,createdAt:serverTimestamp()});
 const pointer=await owner('backupActive/'+c.uid);
 if(process.env.NEXT_PUBLIC_INCREMENTAL_CAPTURE==='true')assert.equal(pointer.fields.testRun.stringValue,c.run);
 await deleteDoc(ref);assert.equal((await getDocFromServer(ref)).exists(),false);
});
test('fixtures and business references are isolated; real stock, cash, retailer and vendor stay unchanged',async()=>{
 const c=await fixture(),sentinel='workspace-sentinel-'+randomUUID();
 const paths=['retailers/','inventoryProducts/','vendors/','cashAccounts/'].map(table=>table+sentinel);
 try{
  for(const path of paths)await owner(path,'PATCH',{untouched:12345});
  assert.equal(businessDoc(c.db,'retailers','test-retailer').path,c.prefix+'/retailers/test-retailer');
  assert.equal(businessCollection(c.db,'entries').path,c.prefix+'/entries');
  assert.throws(()=>businessDoc(c.db,'testWorkspaces','escape'),/not enabled/);
  const entry=invoice();await saveStockSale(c.db,c.uid,entry,null,await context(c));
  assert.equal((await read(c,'inventoryProducts/test-product')).quantityPieces,118);
  assert.equal((await read(c,'saleCosts/'+entry.id)).costPaisa,100000);
  await vendorTransaction(c.db,c.uid,{id:randomUUID(),vendorId:'test-vendor',date:today(),kind:'purchase',items:[makeTradeLine({...entry.items![0],quantityPieces:12,pricePaisa:60000})],payment:'credit',account:'cash',amount:0,note:''});
  assert.equal((await read(c,'vendors/test-vendor')).balancePaisa,720000);
  await transferCash(c.db,c.uid,{id:randomUUID(),from:'cash',to:'petty-cash',amount:10000,note:'Test'});
  assert.equal((await read(c,'cashAccounts/cash')).balance,9990000);
  for(const path of paths)assert.deepEqual((await owner(path)).fields,fields({untouched:12345}));
 }finally{for(const path of paths)await owner(path,'DELETE');}
});
test('accountants and both salesperson roles cannot discover, read, change or reset admin test records',async()=>{
 const c=await fixture();for(const role of ['salesman','zic-salesperson','accountant']){const sales=await client(role);
 await assert.rejects(getDocFromServer(doc(sales.db,'testWorkspaces',c.uid)),denied);
 await assert.rejects(getDocsFromServer(collection(sales.db,c.prefix+'/retailers')),denied);
 await assert.rejects(getDocFromServer(doc(sales.db,c.prefix+'/inventoryProducts/test-product')),denied);
 await assert.rejects(updateDoc(doc(sales.db,c.prefix+'/users/'+c.uid),{role:'admin'}),denied);
 await assert.rejects(openTestWorkspace(sales.db,sales.uid),error=>denied(error)||/Only admins/.test(String(error)));
 await assert.rejects(setDoc(doc(sales.db,'testWorkspaces',sales.uid),{run:randomUUID(),ready:false}),denied);
 }
});
test('salesman preview follows pending, private costs, correction and approval rules',async()=>{
 const c=await fixture();await changeTestRole(c.db,c,'salesman');
 const entry={...invoice(),status:'pending' as const,createdBy:c.uid,createdRole:'salesman' as const};
 const batch=writeBatch(c.db);batch.set(businessDoc(c.db,'entries',entry.id),encodeEntry(entry));batch.update(businessDoc(c.db,'retailers','test-retailer'),{ledgerUpdatedAt:serverTimestamp()});await batch.commit();
 await assert.rejects(getDocFromServer(businessDoc(c.db,'inventoryProducts','test-product')),denied);
 await assert.rejects(getDocFromServer(businessDoc(c.db,'vendors','test-vendor')),denied);
 const changed={...entry,items:entry.items!.map(line=>makeTradeLine({...line,pricePaisa:80000})),amount:160000};
 await saveStockSale(c.db,c.uid,changed,entry,await context(c));
 await changeTestRole(c.db,c,'admin');
 assert.equal((await read(c,'inventoryProducts/test-product')).quantityPieces,120);
 const saved=decodeEntry(await read(c,'entries/'+entry.id),entry.id);
 await reviewEntry(c.db,c.uid,saved,'approved',await context(c));
 assert.equal((await read(c,'inventoryProducts/test-product')).quantityPieces,118);
 assert.equal((await read(c,'entries/'+entry.id)).status,'approved');
});
test('reset restores fixtures and rejects late writes from the previous generation',async()=>{
 const c=await fixture(),oldRef=businessDoc(c.db,'retailers','test-retailer');await updateDoc(oldRef,{notes:'Testing changes'});
 const next=await openTestWorkspace(c.db,c.uid,true),prefix=testPrefix({uid:c.uid,run:next.run});assert.notEqual(next.run,c.run);
 await assert.rejects(updateDoc(oldRef,{notes:'Late offline write'}),denied);
 assert.equal((await getDocFromServer(doc(c.db,prefix+'/retailers/test-retailer'))).data()!.notes,'Testing only');
 assert.equal((await getDocFromServer(doc(c.db,prefix+'/inventoryProducts/test-product'))).data()!.quantityPieces,120);
 assert.equal((await getDocsFromServer(collection(c.db,prefix+'/entries'))).size,0);
 assert.equal((await getDocFromServer(doc(c.db,prefix+'/staffCashAccounts/'+c.uid))).data()!.balance,100000);
 const split=(await getDocFromServer(doc(c.db,prefix+'/staffCashTransfers/test-incoming-staff'))).data()!;
 assert.equal(split.status,'pending');assert.equal(split.walletAmount,2500);
 assert.equal((await getDocsFromServer(collection(c.db,prefix+'/walletRecoveryDeposits'))).size,0);
 await clearOldTestRun(c.db,c);assert.equal((await owner(c.prefix+'/retailers/test-retailer')),null);
});
test('production references stay unchanged on an unscoped database and fixture contacts contain no real numbers',async()=>{
 const c=await client();assert.equal(businessDoc(c.db,'retailers','x').path,'retailers/x');
 for(const [path,data] of testFixtures(c.uid)){assert.ok(!path.includes('testWorkspaces'));if('phone'in data)assert.equal(data.phone,'');}
});

test('eight-product sandbox bills preserve the production atomic-rule budget',async()=>{
 const c=await fixture(),original=await read(c,'inventoryProducts/test-product'),entry=invoice();
 for(let i=1;i<8;i++)await owner(c.prefix+'/inventoryProducts/test-product-'+i,'PATCH',{...original,name:'Test Oil '+i});
 entry.items=Array.from({length:8},(_,i)=>makeTradeLine({...entry.items![0],productId:i?'test-product-'+i:'test-product',name:i?'Test Oil '+i:'Test Oil 1L'}));entry.amount=1200000;
 await saveStockSale(c.db,c.uid,entry,null,await context(c));
 assert.equal((await read(c,'saleCosts/'+entry.id)).costPaisa,800000);
 const range=await reserveNumberRange(c.db,c.uid,'invoice',randomUUID(),randomUUID()),second={...entry,id:randomUUID(),number:shortDocumentNumber('invoice',range.start),numberRangeId:range.id,numberSequence:range.start,numberDeviceId:range.deviceId,createdName:range.ownerName};await saveStockSale(c.db,c.uid,second,null,await context(c,100000+entry.amount));assert.equal((await read(c,'inventoryProducts/test-product')).quantityPieces,116);assert.equal((await read(c,'entries/'+second.id)).createdName,'Muhammad');
});

test('admin can preview accountant management without exposing owner-only account activity',async()=>{
 const c=await fixture();await changeTestRole(c.db,c,'accountant');
 assert.equal((await read(c,'users/'+c.uid)).name,'Test Accountant');assert.equal((await read(c,'staffDirectory/'+c.uid)).role,'accountant');
 await getDocFromServer(businessDoc(c.db,'inventoryProducts','test-product'));await getDocFromServer(businessDoc(c.db,'vendors','test-vendor'));
 const entry={...invoice(),createdBy:c.uid,createdName:'Test Accountant',createdRole:'accountant' as const};
 await assert.rejects(saveStockSale(c.db,c.uid,entry,null,await context(c)),denied);
 const movement={id:randomUUID(),from:'cash' as const,to:'petty-cash' as const,amount:10000,note:'Accountant preview',date:today()};
 await assert.rejects(transferCash(c.db,c.uid,movement),denied);
 await enqueue(c.db,c.uid,{kind:'transfer',...movement});
 await enqueue(c.db,c.uid,{kind:'ledger',rows:[entry]});
 const request=async(id:string)=>({id,...await read(c,'approvalRequests/'+id)} as Approval);
 const row=await request(movement.id);
 await assert.rejects(updateDoc(businessDoc(c.db,'approvalRequests',row.id),{status:'approved',reviewedBy:c.uid,reviewedAt:serverTimestamp()}),denied);
 await assert.rejects(enqueue(c.db,c.uid,{kind:'transfer',...movement,amount:10}),denied);
 assert.equal((await read(c,'inventoryProducts/test-product')).quantityPieces,120);
 await assert.rejects(getDocsFromServer(businessCollection(c.db,'accountPresence')),denied);
 await assert.rejects(getDocFromServer(businessDoc(c.db,'accountPresence','other-staff')),denied);
 await changeTestRole(c.db,c,'admin');assert.equal((await read(c,'users/'+c.uid)).name,'Test Admin');
 const actor={uid:c.uid,active:true as const,name:'Test Admin',email:'testing@example.test',role:'admin' as const};
 const results=await Promise.allSettled([1,2].map(()=>decide(c.db,actor,c.run,row,true)));
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 assert.equal((await read(c,'cashAccounts/petty-cash')).balance,10000);
 await decide(c.db,actor,c.run,await request(entry.id),true,await context(c));
 assert.equal((await read(c,'inventoryProducts/test-product')).quantityPieces,118);
 assert.equal((await read(c,'entries/'+entry.id)).submittedBy,c.uid);
 await getDocsFromServer(businessCollection(c.db,'accountPresence'));
});

test('customer cash and credit sales plus recovery use FIFO, accounts and separate balances for admin/accountant',async()=>{
 for(const named of [true,false]){
  const c=await fixture(),role='admin' as const;
  const customer=makeCustomer({name:named?'Named customer':'',phone:''},'test-customer'),{id,...data}=customer;await setDoc(businessDoc(c.db,'retailers',id),data);
  const version=async()=>({before:0,checks:[{id,version:ledgerVersion((await read(c,'retailers/'+id)).ledgerUpdatedAt)}]});
  // Reserve numbers through the same device-range workflow as the current app.
  const range=await reserveNumberRange(c.db,c.uid,'invoice',randomUUID(),randomUUID());
  const numbered=(sequence:number)=>({...invoice(),number:shortDocumentNumber('invoice',sequence),numberRangeId:range.id,numberSequence:sequence,numberDeviceId:range.deviceId,createdName:range.ownerName});
  const credit={...numbered(range.start),retailerId:id,createdBy:c.uid,createdRole:role,date:'2026-11-28'};await assert.doesNotReject(saveStockSale(c.db,c.uid,credit,null,await version()),'customer credit invoice');
  assert.equal((await read(c,'entries/'+credit.id)).balanceAfter,150000);assert.equal((await read(c,'inventoryProducts/test-product')).quantityPieces,118);assert.equal((await read(c,'cashAccounts/cash')).balance,10000000);
  const cash={...numbered(range.start+1),retailerId:id,type:'cash-sale' as const,paymentAccount:'cash' as const,date:'2026-11-28'};const cashContext={...await version(),before:150000};await assert.doesNotReject(saveStockSale(c.db,c.uid,cash,null,cashContext),'customer cash invoice');
  assert.equal((await read(c,'entries/'+cash.id)).balanceAfter,150000);assert.equal((await read(c,'cashAccounts/cash')).balance,10150000);assert.equal((await read(c,'inventoryProducts/test-product')).quantityPieces,116);assert.equal((await read(c,'saleCosts/'+cash.id)).costPaisa,100000);
  const recovery:Entry={...invoice(),id:randomUUID(),retailerId:id,type:'recovery',amount:50000,items:undefined,paymentAccount:'muhammad-easypaisa',date:'2026-11-28',createdBy:c.uid,createdRole:role,status:'approved'};recovery.number=documentNumber('recovery',recovery.id,recovery.date);
  const batch=writeBatch(c.db);batch.set(businessDoc(c.db,'entries',recovery.id),encodeEntry(recovery));appendReceiptAccounts(batch,c.db,null,recovery,c.uid);batch.update(businessDoc(c.db,'retailers',id),{ledgerUpdatedAt:serverTimestamp()});await batch.commit();
  assert.equal((await read(c,'cashAccounts/muhammad-easypaisa')).balance,50000);assert.equal((await read(c,'retailers/test-retailer')).opening[0],100000);assert.ok((await read(c,'retailers/'+id)).ledgerUpdatedAt);
  const before=await read(c,'entries/'+cash.id),edit={...decodeEntry(before,cash.id),discountPaisa:10000,amount:140000};await saveStockSale(c.db,c.uid,edit,decodeEntry(before,cash.id),{...await version(),before:100000});assert.equal((await read(c,'cashAccounts/cash')).balance,10140000);assert.equal((await read(c,'inventoryProducts/test-product')).quantityPieces,116);
 }
});
test('customer accounts cannot be reclassified and staff cannot create or submit customer sales or recoveries',async()=>{
 const c=await fixture(),{id,...data}=makeCustomer({name:'Restricted customer',phone:''},'restricted-customer');await setDoc(businessDoc(c.db,'retailers',id),data);
 await assert.rejects(updateDoc(businessDoc(c.db,'retailers',id),{accountType:'retailer'}),denied);
 for(const role of ['salesman','zic-salesperson'] as const){await changeTestRole(c.db,c,role);await assert.rejects(setDoc(businessDoc(c.db,'retailers','staff-customer'),data),denied);
  const entry={...invoice(),retailerId:id,createdBy:c.uid,createdRole:role,status:'pending' as const};await assert.rejects(saveStockSale(c.db,c.uid,entry,null,{before:0,checks:[]}),/Only admin and accountant/);
  for(const type of ['sale','cash-sale','recovery'] as const){const pending:Entry={...entry,id:randomUUID(),type,...(type!=='sale'?{paymentAccount:'muhammad-easypaisa' as const}:{}),...(type==='recovery'?{items:undefined}:{})};pending.number=documentNumber(type,pending.id,pending.date);const batch=writeBatch(c.db);batch.set(businessDoc(c.db,'entries',pending.id),encodeEntry(pending));appendReceiptAccounts(batch,c.db,null,pending,c.uid);batch.update(businessDoc(c.db,'retailers',id),{ledgerUpdatedAt:serverTimestamp()});await assert.rejects(batch.commit(),denied);}
 }
});

test('vendor opening payables/advances are atomic, preserve cash and stock, and survive contact edits and trading',async()=>{
 for(const amountPaisa of [123456,-250000]){const c=await fixture();const opening={amountPaisa,date:'2026-11-28'},vendorId='opening-vendor';await saveVendor(c.db,c.uid,vendorId,{name:'Opening vendor',contacts:[],opening},0);
  let vendor=await read(c,'vendors/'+vendorId);assert.equal(vendor.balancePaisa,opening.amountPaisa);assert.equal(vendor.openingDate,opening.date);assert.equal((await read(c,'vendorEntries/'+vendor.openingEntryId)).kind,'opening');assert.equal((await read(c,'cashAccounts/cash')).balance,10000000);assert.equal((await read(c,'inventoryProducts/test-product')).quantityPieces,120);
  await saveVendor(c.db,c.uid,vendorId,{name:'Renamed vendor',contacts:[]},vendor.version);vendor=await read(c,'vendors/'+vendorId);assert.equal(vendor.openingBalancePaisa,opening.amountPaisa);
  await vendorTransaction(c.db,c.uid,{id:'opening-credit-purchase',vendorId,date:today(),kind:'purchase',items:[makeTradeLine({productId:'test-product',name:'Test Oil 1L',volumeMl:1000,piecesPerCarton:12,quantityPieces:2,priceBasis:'piece',pricePaisa:1000})],payment:'credit',account:'cash',amount:0,note:''});await vendorTransaction(c.db,c.uid,{id:'opening-payment',vendorId,date:today(),kind:'payment',items:[],payment:'cash',account:'cash',amount:1500,note:''});vendor=await read(c,'vendors/'+vendorId);assert.equal(vendor.balancePaisa,opening.amountPaisa+500);assert.equal((await read(c,'cashAccounts/cash')).balance,9998500);await setVendorOpeningBalance(c.db,c.uid,{...vendor,id:vendorId} as Vendor,opening);assert.equal((await read(c,'vendors/'+vendorId)).balancePaisa,opening.amountPaisa+500);await assert.rejects(setVendorOpeningBalance(c.db,c.uid,{...vendor,id:vendorId} as Vendor,{...opening,amountPaisa:999}),/already recorded/);await assert.rejects(updateDoc(businessDoc(c.db,'vendorEntries',vendor.openingEntryId),{amount:1}),denied);
 }
});
test('an existing vendor opening adds to recorded trading without resetting it and concurrent setup applies once',async()=>{
 const c=await fixture();await vendorTransaction(c.db,c.uid,{id:'before-opening-purchase',vendorId:'test-vendor',date:today(),kind:'purchase',items:[makeTradeLine({productId:'test-product',name:'Test Oil 1L',volumeMl:1000,piecesPerCarton:12,quantityPieces:3,priceBasis:'piece',pricePaisa:1000})],payment:'credit',account:'cash',amount:0,note:''});const vendor={...await read(c,'vendors/test-vendor'),id:'test-vendor'} as Vendor,cash=(await read(c,'cashAccounts/cash')).balance,stock=(await read(c,'inventoryProducts/test-product')).quantityPieces;
 const result=await Promise.allSettled([50000,70000].map(amountPaisa=>setVendorOpeningBalance(c.db,c.uid,vendor,{amountPaisa,date:'2026-11-28'})));assert.equal(result.filter(r=>r.status==='fulfilled').length,1);const after=await read(c,'vendors/test-vendor');assert.equal(after.balancePaisa,3000+after.openingBalancePaisa);assert.equal((await read(c,'cashAccounts/cash')).balance,cash);assert.equal((await read(c,'inventoryProducts/test-product')).quantityPieces,stock);assert.equal((await read(c,'vendorEntries/before-opening-purchase')).balanceAfter,3000);
});
test('vendor opening balances require management and a matching immutable ledger entry',async()=>{
 const c=await fixture(),vendor={...await read(c,'vendors/test-vendor'),id:'test-vendor'} as Vendor;await assert.rejects(updateDoc(businessDoc(c.db,'vendors','test-vendor'),{balancePaisa:10000,openingBalancePaisa:10000,openingDate:'2026-11-28',openingEntryId:'0000000000000-opening-test-vendor',lastEntryId:'0000000000000-opening-test-vendor',version:vendor.version+1,updatedBy:c.uid,updatedAt:serverTimestamp()}),denied);
 for(const role of ['salesman','zic-salesperson'] as const){await changeTestRole(c.db,c,role);await assert.rejects(setVendorOpeningBalance(c.db,c.uid,vendor,{amountPaisa:10000,date:'2026-11-28'}),/Only admin and accountant/);await assert.rejects(saveVendor(c.db,c.uid,'forged-opening',{name:'Forged',contacts:[],opening:{amountPaisa:100,date:'2026-11-28'}},0),/Only admins/);}
});

import {submitReturn,reviewReturn} from '../lib/sale-return-writes';
import {freshBalanceContext} from '../lib/settlement-writes';
test('test workspace isolates return credit, FIFO restoration, refunds and source-invoice protection',async()=>{
 const c=await fixture();
 function request(sourceSaleId='',refund=false):Entry{const id=randomUUID();return {id,retailerId:'test-retailer',type:'sale-return',amount:75000,note:'Fixture return',date:today(),dueDate:'',createdAt:new Date().toISOString(),createdBy:c.uid,createdRole:'admin',createdName:'Muhammad',status:'pending',number:'RTN-'+id,customerBalanceBefore:100000,customerBalanceAfter:refund?100000:25000,returnInfo:{productId:'test-product',productName:'Test Oil 1L',brandId:'test-brand',quantityPieces:1,sourceSaleId,condition:'resellable',settlement:refund?'refund':'credit',refundAccount:refund?'cash':''}};}
 const credit=request();await submitReturn(c.db,c.uid,credit,{stockCostPaisa:50000,newProduct:null});await reviewReturn(c.db,c.uid,credit,'approved',await freshBalanceContext(c.db,credit));assert.equal((await read(c,'inventoryProducts/test-product')).quantityPieces,121);
 const sale={...invoice(),type:'cash-sale' as const,paymentAccount:'cash' as const,date:today()};await saveStockSale(c.db,c.uid,sale,null,await freshBalanceContext(c.db,sale));const refund=request(sale.id,true);await submitReturn(c.db,c.uid,refund,{stockCostPaisa:null,newProduct:null});await reviewReturn(c.db,c.uid,refund,'approved',await freshBalanceContext(c.db,refund));assert.equal((await read(c,'inventoryProducts/test-product')).quantityPieces,120);assert.equal((await read(c,'cashAccounts/cash')).balance,10075000);assert.equal((await read(c,'entries/'+sale.id)).returnLockId,refund.id);assert.equal((await read(c,'saleReturnCosts/'+refund.id)).costPaisa,50000);assert.equal((await getDocFromServer(doc(c.db,'entries',refund.id))).exists(),false);
});
import {splitRecoveryId} from '../lib/recovery-split';
import {visitRecoveryId} from '../lib/retailer-visit';
test('mixed recovery and cash sale aggregate a shared online account inside the test workspace',async()=>{
 const c=await fixture(),s={...invoice(),type:'cash-sale' as const,paymentAccount:'albaraka-ct' as const,createdBy:c.uid,createdRole:'admin' as const,createdName:'Muhammad',status:'approved' as const,date:today()},id=visitRecoveryId(s.id);
 const cash:Entry={...s,id,type:'recovery',items:undefined,amount:30000,paymentAccount:'cash',number:documentNumber('recovery',id,today()),customerBalanceBefore:100000,customerBalanceAfter:70000},online:Entry={...cash,id:splitRecoveryId(id),amount:20000,paymentAccount:'albaraka-ct',number:documentNumber('recovery',splitRecoveryId(id),today()),customerBalanceBefore:70000,customerBalanceAfter:50000};
 await saveStockSale(c.db,c.uid,s,null,await freshBalanceContext(c.db,s),cash,online);assert.equal((await read(c,'cashAccounts/albaraka-ct')).balance,170000);assert.equal((await read(c,'cashAccounts/cash')).balance,10030000);assert.equal((await read(c,'entries/'+s.id)).balanceAfter,50000);
});

test('cash handover fixtures support recipient confirmations and admin corrections within the isolated run',async()=>{
 const {writeStaffTransfer}=await import('../lib/staff-transfer-writes');
 const c=await fixture();
 const profile=(role:'salesman'|'accountant'|'admin')=>({uid:c.uid,email:'testing@example.test',name:role==='admin'?'Test Admin':role==='accountant'?'Test Accountant':'Test Salesperson',role,active:true as const});
 await changeTestRole(c.db,c,'salesman');
 const staff={...await read(c,'staffCashTransfers/test-incoming-staff'),id:'test-incoming-staff'} as import('../lib/staff-transfers').StaffTransfer;
 await writeStaffTransfer(c.db,profile('salesman'),staff.id,staff,'receive');
 assert.equal((await read(c,'staffCashAccounts/'+c.uid)).balance,107500);
 await changeTestRole(c.db,c,'accountant');
 const cash={...await read(c,'staffCashTransfers/test-incoming-cash'),id:'test-incoming-cash'} as import('../lib/staff-transfers').StaffTransfer;
 await writeStaffTransfer(c.db,profile('accountant'),cash.id,cash,'receive');
 assert.equal((await read(c,'cashAccounts/cash')).balance,10010000);
 await changeTestRole(c.db,c,'admin');
 const received={...await read(c,'staffCashTransfers/'+cash.id),id:cash.id} as import('../lib/staff-transfers').StaffTransfer;
 await writeStaffTransfer(c.db,profile('admin'),cash.id,received,'save',{recipientId:c.uid,recipientName:received.recipientName,recipientKind:'cash',amount:15000,date:received.date,note:''},'Test correction');
 assert.equal((await read(c,'cashAccounts/cash')).balance,10015000);
 assert.equal((await read(c,'staffCashTransfers/'+cash.id)).receivedAmount,10000);
});

test('accountant purchase, expense, recovery and rejected withdrawal post only after approval',async()=>{
 const c=await fixture(),actor={uid:c.uid,name:'Test Admin',email:'testing@example.test',active:true as const,role:'admin' as const};
 const {saveExpenseCategory}=await import('../lib/expense-writes');
 await saveExpenseCategory(c.db,c.uid,{id:'fuel',name:'Fuel',active:true,staffAllowed:false});
 const date=today(),purchase={kind:'purchase',vendorId:'test-vendor',account:'cash',id:randomUUID(),items:invoice().items,amount:0,note:'',date,payment:'credit'};
 const expense={kind:'expense',id:randomUUID(),date,account:'cash',categoryId:'fuel',categoryName:'Fuel',description:'Fuel',amount:300,staffName:'',staffId:'',staffVisible:false,createdAt:new Date().toISOString()};
 const withdrawal={kind:'withdrawal',id:randomUUID(),date,account:'cash',note:'',amount:700};
 const payment={id:randomUUID(),date,createdAt:new Date().toISOString(),retailerId:'test-retailer',type:'recovery',paymentAccount:'cash',amount:1000,dueDate:'',note:''};
 await changeTestRole(c.db,c,'accountant');
 for(const row of [purchase,expense,withdrawal,{kind:'ledger',rows:[payment]}])await enqueue(c.db,c.uid,row);
 assert.equal((await read(c,'inventoryProducts/test-product')).quantityPieces,120);
 await changeTestRole(c.db,c,'admin');
 for(const {id} of [purchase,expense,withdrawal,payment])await decide(c.db,actor,c.run,{id,...await read(c,'approvalRequests/'+id)} as Approval,id!==withdrawal.id,await context(c));
 assert.equal((await read(c,'inventoryProducts/test-product')).quantityPieces,122);
 assert.equal((await read(c,'vendors/test-vendor')).balancePaisa,150000);
 assert.equal((await read(c,'cashAccounts/cash')).balance,10000700);
 assert.equal((await read(c,'approvalRequests/'+withdrawal.id)).status,'cancelled');
});

test('approved DSR copies are shared with every role and only admins can publish a current version',async()=>{
 const c=await fixture();
 const {publishDSR,publishApprovedDay}=await import('../lib/publish-dsr');
 const {makeDailyReport}=await import('../lib/settlement-report');
 const {approveDay}=await import('../lib/settlement-writes');
 const actor={uid:c.uid,name:'Test Admin',email:'testing@example.test',role:'admin' as const,active:true as const};
 const entry=invoice();await saveStockSale(c.db,c.uid,entry,null,await context(c));
 const saved=decodeEntry(await read(c,'entries/'+entry.id),entry.id);
 await approveDay(c.db,actor,today(),[saved],[],[],undefined,[]);
 const approval=await read(c,'settlementReports/'+today());
 const directory=new Map([['test-retailer',{...await read(c,'retailers/test-retailer'),id:'test-retailer'} as import('../lib/ledger').Retailer]]);
 const model=makeDailyReport(approval as any,[saved],directory,[],[],[]);
 await publishApprovedDay(c.db,c.uid,today(),[saved],directory,[]);
 const body=(await read(c,'publishedDSR/'+today())).body;
 for(const role of ['accountant','salesman','zic-salesperson'] as const){
  await changeTestRole(c.db,c,role);
  assert.equal((await read(c,'publishedDSR/'+today())).body,body);
  assert.equal((await read(c,'settlementReports/'+today())).version,model.version);
  await assert.rejects(setDoc(businessDoc(c.db,'publishedDSR',today()),{version:model.version,body,by:c.uid,at:serverTimestamp()}),denied);
 }
 await changeTestRole(c.db,c,'admin');
 await assert.rejects(publishDSR(c.db,c.uid,{...model,version:model.version+1}),/changed/);
});

test('analytics reads only relevant windows, preserves totals, and refreshes external changes',async()=>{
 const {reportSession,reportGroup,readReportRows}=await import('../lib/report-session');
 const {divide,profitBridge,incentive,oilChannels,insights}=await import('../lib/management');
 const c=await fixture(),calls:string[]=[];
 const put=(path:string,data:unknown)=>owner(c.prefix+'/'+path,'PATCH',data);
 const terms={title:'Quarter',from:'2026-10-01',to:'2026-12-25',vendor:'v',basis:'Purchases' as const,target:1000,extra:500,carry:0,carryCredit:0,rates:[],bonusOnlyRated:false,confirmed:null,used:0,exclude:[],reference:''};
 const purchase={kind:'purchase',vendorId:'v',amount:1000,items:[{productId:'z',quantityPieces:2,volumeMl:1000}]};
 await Promise.all([
  put('analyticsPlans/admin-scheme-q',{version:1,body:JSON.stringify({type:'scheme',terms})}),
  put('vendorEntries/old',{...purchase,date:'2025-09-01'}),
  put('vendorEntries/lot',{...purchase,date:'2026-10-01'}),
  put('vendorEntries/end',{...purchase,date:'2026-12-25'}),
  put('vendorEntries/payment',{kind:'payment',amount:123,date:'2026-12-02'}),
  put('inventoryProducts/z',{brandId:'zic',name:'Oil',volumeMl:1000,kind:'fluid'}),
  put('entries/invoice',{date:'2026-12-02',retailerId:'shop',type:'sale',status:'approved',amount:3000}),
  put('saleCosts/invoice',{entryId:'invoice',revenuePaisa:3000,costPaisa:2000,allocations:[{id:'lot',productId:'z',pieces:1}]}),
  put('expenses/test-cost',{date:'2026-12-02',status:'approved',categoryName:'Fuel',amount:300})
 ]);
 const open=()=>reportSession('2026-12-01','2026-12-02',async(name,...filters)=>{
  calls.push(name);
  return readReportRows(c.db,name,...filters);
 });
 const session=open(),load=(view:string)=>session.load(reportGroup(view),[],new Map());
 const [r]=await Promise.all([load('Results'),load('Litres')]);
 assert.equal(calls.filter(n=>n==='vendorEntries').length,1);
 for(const n of ['staffDirectory','cashAccounts','financeAccounts','vendors'])assert.ok(!calls.includes(n));
 assert.deepEqual(r.purchases.map(p=>p.id).sort(),['end','lot','payment']);
 const all=await getDocsFromServer(businessCollection(c.db,'vendorEntries'));
 const original={...r,purchases:all.docs.map(d=>({...d.data(),id:d.id} as typeof r.purchases[number]))};
 assert.deepEqual(oilChannels(r),oilChannels(original));
 assert.deepEqual(insights(r),insights(original));
 assert.equal(divide(r,'Oil').report.result,700);
 assert.deepEqual(profitBridge(r),profitBridge(original));
 assert.equal(profitBridge(r).conditional,500);
 assert.equal(incentive(r,terms).volume,4000);
 await Promise.all([load('Team'),load('Cash'),load('Cash'),load('Supply')]);
 for(const n of ['staffDirectory','cashAccounts','financeAccounts','vendors'])assert.equal(calls.filter(k=>k===n).length,1);
 const expanded=await load('Targets'),earlier={...terms,from:'2025-09-01'};
 assert.equal(incentive(expanded,earlier).volume,6000);
 session.update([{id:'admin-scheme-q',version:2,plan:{type:'scheme',terms:earlier}}]);
 assert.equal(session.current(r).plans[0].version,2);
 assert.equal(incentive(await load('Results'),earlier).volume,6000);
 await put('expenses/test-cost',{date:'2026-12-02',status:'approved',categoryName:'Fuel',amount:400});
 assert.equal(divide(await open().load('Core',[],new Map()),'Oil').report.result,600);
});

test('stored statements reconcile, refresh after edits and restrict access by role',async()=>{
 const {loadSummary}=await import('../lib/summary-store');
 const c=await fixture(),from='2026-12-01',to='2026-12-17',o={from,to,history:[],directory:new Map(),uid:c.uid,admin:true};
 const key='analyticsSummaries/'+from+'_'+to;
 const bill=(version:number,status:string,amount:number)=>owner(c.prefix+'/expenses/internet','PATCH',{version,status,amount,date:from,categoryName:'Internet'});
 await bill(1,'approved',300);
 const first=await loadSummary(c.db,o);
 assert.equal(first.summary.Company.spend,300);
 assert.equal(first.mode,'rebuilt');
 const second=await loadSummary(c.db,o);
 assert.equal(second.mode,'stored');
 assert.deepEqual(second.summary,first.summary);
 await bill(2,'approved',600);
 assert.equal((await loadSummary(c.db,o)).summary.Oil.spend,600);
 await bill(3,'cancelled',600);
 assert.equal((await loadSummary(c.db,o)).summary.Oil.spend,0);
 const record=await read(c,key);
 assert.equal(record.version,3);
 await assert.rejects(updateDoc(businessDoc(c.db,key),{version:2,at:serverTimestamp()}),denied);
 await owner(c.prefix+'/'+key,'PATCH',{...record,body:'invalid'});
 assert.equal((await loadSummary(c.db,o)).mode,'rebuilt');
 await changeTestRole(c.db,c,'accountant');
 assert.ok(await read(c,key));
 await assert.rejects(updateDoc(businessDoc(c.db,key),{version:5,at:serverTimestamp()}),denied);
 for(const role of ['salesman','zic-salesperson'] as const){
  await changeTestRole(c.db,c,role);
  await assert.rejects(read(c,key),denied);
 }
});

test('P&L choices survive accountant approval and archive decisions commit atomically',async()=>{
 const {setRetailerDeleted}=await import('../lib/delete-retailer');
 const c=await fixture(),uid=c.uid;
 const actor={uid,active:true as const,name:'Test Admin',email:'testing@example.test',role:'admin' as const};
 const e={id:randomUUID(),type:'adjustment',retailerId:'test-retailer',amount:-5000,note:'Waiver',pnl:true,date:today(),dueDate:'',createdAt:new Date().toISOString()};
 const v={kind:'adjustment',id:randomUUID(),vendorId:'test-vendor',amount:-3000,pnl:true,date:today(),reason:'Supplier waiver'};
 const stale=await context(c);
 await changeTestRole(c.db,c,'accountant');
 await enqueue(c.db,uid,{kind:'ledger',rows:[e]});
 await enqueue(c.db,uid,v);
 await changeTestRole(c.db,c,'admin');
 for(const {id} of [e,v])await decide(c.db,actor,c.run,{id,...await read(c,'approvalRequests/'+id)} as Approval,true,await context(c));
 assert.equal((await read(c,'entries/'+e.id)).pnl,true);
 assert.equal((await read(c,'vendorEntries/'+v.id)).pnl,true);
 const retailer={id:e.retailerId,...await read(c,'retailers/test-retailer')} as import('../lib/ledger').Retailer;
 await assert.rejects(setRetailerDeleted(c.db,uid,retailer,true),/Choose whether/);
 await assert.rejects(setRetailerDeleted(c.db,uid,retailer,true,{context:stale,loss:true}),/ledger changed/);
 await setRetailerDeleted(c.db,uid,retailer,true,{context:await context(c,95000),loss:true});
 const path='analyticsPlans/op-writeoff-test-retailer';
 assert.equal(JSON.parse((await read(c,path)).body).amount,95000);
 await setRetailerDeleted(c.db,uid,retailer,false);
 await setRetailerDeleted(c.db,uid,retailer,true,{loss:false});
 assert.equal(JSON.parse((await read(c,path)).body).amount,0);
});

test('a new Hassan split handover appears and can be accepted in the Tajammul view',async()=>{
 const {writeStaffTransfer}=await import('../lib/staff-transfer-writes');
 const {staffTransferQueries}=await import('../lib/staff-transfer-queries');
 const c=await fixture(),id='test-new-split';
 const actor=(role:'salesman'|'accountant'|'zic-salesperson')=>({uid:c.uid,email:'testing@example.test',name:'Test Salesperson',active:true as const,role});
 await changeTestRole(c.db,c,'zic-salesperson');
 const sent=await writeStaffTransfer(c.db,actor('zic-salesperson'),id,null,'save',{recipientId:'test-tajammul',recipientName:'Tajammul',recipientKind:'staff',amount:50000,walletAmount:25000,date:today(),note:''});
 await changeTestRole(c.db,c,'accountant');
 await assert.rejects(writeStaffTransfer(c.db,actor('accountant'),id,sent,'receive'));
 await changeTestRole(c.db,c,'salesman');
 const pages=await Promise.all(staffTransferQueries(c.db,c.uid,false,30,'test-tajammul').map(getDocsFromServer));
 assert.ok(pages.some(p=>p.docs.some(d=>d.id===id)));
 const accepted=await writeStaffTransfer(c.db,actor('salesman'),id,sent,'receive');
 assert.equal(accepted.receivedBy,'test-tajammul');
 assert.equal((await read(c,'staffCashAccounts/test-tajammul')).balance,25000);
 assert.equal((await read(c,'staffCashAccounts/'+c.uid)).balance,50000);
 await updateDoc(businessDoc(c.db,'staffCashTransfers',id),{walletRequestedAccount:'muhammad-easypaisa',walletRequestedAt:serverTimestamp()});
 assert.equal((await read(c,'staffCashTransfers/'+id)).walletRequestedAccount,'muhammad-easypaisa');
});

test('Supply customer deposits move cash once and support partial and final refunds',async()=>{
 const {payRefundableDeposit,receiveDepositRefund}=await import('../lib/refundable-deposits');
 const c=await fixture(),customerId='refund-customer',id=randomUUID(),date=today();
 await owner(c.prefix+'/retailers/'+customerId,'PATCH',{...makeCustomer({name:'Refund customer',phone:''},customerId)});
 await owner(c.prefix+'/analyticsPlans/op-party-c'+customerId,'PATCH',{body:JSON.stringify({type:'party',line:'Supply'}),version:1});
 const payment={id,date,account:'cash' as const,amount:3050000};
 const cash=await read(c,'cashAccounts/cash');
 await payRefundableDeposit(c.db,c.uid,customerId,payment,'Refundable registration fee');
 assert.equal((await read(c,'cashAccounts/cash')).balance,cash.balance-payment.amount);
 const record=async()=>({...await read(c,'refundableDeposits/'+id),id}) as import('../lib/refundable-deposits').RefundableDeposit;
 const paid=await record();
 assert.equal(paid.remaining,payment.amount);
 await assert.rejects(payRefundableDeposit(c.db,c.uid,customerId,payment,'Refundable registration fee'),/already recorded/);
 await assert.rejects(receiveDepositRefund(c.db,c.uid,paid,{...payment,amount:payment.amount+1}),/remaining balance/);
 await receiveDepositRefund(c.db,c.uid,paid,{...payment,amount:1500000});
 const partial=await record();
 assert.equal(partial.remaining,1550000);
 await assert.rejects(receiveDepositRefund(c.db,c.uid,paid,{...payment,amount:1}),/changed/);
 await receiveDepositRefund(c.db,c.uid,partial,{...payment,amount:partial.remaining});
 assert.equal((await record()).remaining,0);
 assert.equal((await read(c,'cashAccounts/cash')).balance,cash.balance);
 assert.equal((await getDocsFromServer(businessCollection(c.db,'entries'))).size,0);
 assert.equal((await getDocsFromServer(businessCollection(c.db,'expenses'))).size,0);
 await changeTestRole(c.db,c,'accountant');
 await assert.rejects(getDocFromServer(businessDoc(c.db,'refundableDeposits',id)),denied);
});
