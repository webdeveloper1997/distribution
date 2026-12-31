import {setDoc,updateDoc,deleteDoc,writeBatch} from '../lib/firestore';
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {initializeApp,deleteApp,type FirebaseApp} from 'firebase/app';
import {initializeAuth,inMemoryPersistence,connectAuthEmulator,signInWithEmailAndPassword} from 'firebase/auth';
import {initializeFirestore,memoryLocalCache,connectFirestoreEmulator,doc,getDocFromServer,getDocsFromServer,collection,query,where,documentId,orderBy,limit,serverTimestamp,disableNetwork,enableNetwork,type Firestore} from 'firebase/firestore';
import {seedLocalAccounts,localProject,fields} from '../scripts/seed-local-auth.mjs';
import {saveInventoryCatalog,saveInventoryProduct,setInventoryFrequentlyUsed,setInventoryVerified,setOfficeStock} from '../lib/inventory-writes';
import {inventoryFields,inventoryView,type InventoryFields} from '../lib/inventory';
const root=`http://127.0.0.1:18080/v1/projects/${localProject}/databases/(default)/documents`,apps:FirebaseApp[]=[],prefix='inventory-test-'+randomUUID(),productIds:string[]=[],catalogIds:{path:string;id:string}[]=[];
const accounts=seedLocalAccounts();
async function owner(path:string,method='GET',body?:unknown){const r=await fetch(root+path,{method,headers:{Authorization:'Bearer owner','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});if(r.status===404)return null;const value=await r.json();if(!r.ok)throw Error(JSON.stringify(value));return value;}
async function client(role='admin'){const account=(await accounts).find(a=>a.role===role)!,app=initializeApp({projectId:localProject,apiKey:'demo-recovery-api-key',authDomain:'demo-recovery.firebaseapp.com'},prefix+randomUUID());apps.push(app);const auth=initializeAuth(app,{persistence:inMemoryPersistence});connectAuthEmulator(auth,'http://127.0.0.1:19099',{disableWarnings:true});const db=initializeFirestore(app,{localCache:memoryLocalCache(),experimentalForceLongPolling:true});connectFirestoreEmulator(db,'127.0.0.1',18080);await signInWithEmailAndPassword(auth,account.email,account.password);return {db,uid:account.uid};}
const denied=(error:unknown)=>(error as {code?:string}).code==='permission-denied';
async function setup(){const c=await client(),categoryId=prefix+'category',brandId=prefix+'brand';await saveInventoryCatalog(c.db,c.uid,'categories',categoryId,'Engine oil');await saveInventoryCatalog(c.db,c.uid,'brands',brandId,'Fixture brand',categoryId);catalogIds.push({path:'inventoryCategories',id:categoryId},{path:'inventoryBrands',id:brandId});const id=prefix+randomUUID();productIds.push(id);const p:InventoryFields={name:'Fixture 0.7L x12',brandId,categoryId:'',kind:'fluid',volumeMl:700,piecesPerCarton:12,quantityPieces:24,costPaisa:12345,costBasis:'piece',inventoryVerified:false,reviewNote:''};return {...c,id,p};}
async function product(db:Firestore,id:string){return (await getDocFromServer(doc(db,'inventoryProducts',id))).data()!;}
after(async()=>{for(const id of productIds){const result=await owner(':runQuery','POST',{structuredQuery:{from:[{collectionId:'inventoryMovements'}],where:{fieldFilter:{field:{fieldPath:'productId'},op:'EQUAL',value:{stringValue:id}}}}});for(const row of result??[])if(row.document)await owner('/inventoryMovements/'+row.document.name.split('/').at(-1),'DELETE');await owner('/inventoryProducts/'+id,'DELETE');await owner('/inventoryViews/'+id,'DELETE');}for(const row of catalogIds)await owner('/'+row.path+'/'+row.id,'DELETE');for(const app of apps)await deleteApp(app);});
test('opening importer blocks unconfirmed units, atomically imports isolated stock once and never overwrites edits',async()=>{
 const admin=(await accounts).find(a=>a.role==='admin')!;
 const temp=await mkdtemp(join(tmpdir(),'inventory-import-')),path=join(temp,'plan.json'),batchId='stock-2026-11-28-'+('a'.repeat(12)),brandId=prefix+'import-brand';
 const products=Array.from({length:79},(_,index)=>({id:'opening-20261128-r'+String(index+1).padStart(3,'0'),name:'Synthetic product '+index,brandId,categoryId:'',kind:'fluid',volumeMl:700,piecesPerCarton:12,quantityPieces:2,costPaisa:100,costBasis:'piece',inventoryVerified:false,reviewNote:'',source:{batchId,row:index+1,group:'Synthetic',description:'Synthetic product',quantity:2,averageCostPaisa:100,assetValuePaisa:200,quantityFormula:'',issues:[]}}));
 const plan={schemaVersion:1,batchId,sourceSha256:'a'.repeat(64),businessDate:'2026-11-28',brands:[{id:brandId,name:'Synthetic brand',categoryId:''}],products,blockers:['Owner confirmation needed'],ownerConfirmedUnits:false};
 const run=()=>promisify(execFile)(process.execPath,['--import','tsx',resolve('scripts/import-inventory.ts'),path,'--apply','--emulator'],{cwd:process.cwd(),timeout:30000,env:{...process.env,RECOVERY_INVENTORY_ADMIN_UID:admin.uid}});
 // An existing dev inventory must never be cleared merely to run a test.
 const before=await owner('/inventoryProducts?pageSize=1');assert.equal((before?.documents??[]).length,0,'Use an empty demo inventory for the opening-import test.');
 try{
  await writeFile(path,JSON.stringify(plan));await assert.rejects(run(),/pending owner/);assert.equal((await owner('/inventoryProducts?pageSize=1')).documents?.length??0,0);
  plan.blockers=[];plan.ownerConfirmedUnits=true;await writeFile(path,JSON.stringify(plan));const applied=await run();assert.match(applied.stdout,/Verified create-only import: 79 products/);
  const rows=await owner('/inventoryProducts?pageSize=1000');assert.equal(rows.documents.length,79);assert.ok(rows.documents.every((d:any)=>d.fields.inventoryVerified.booleanValue===false));
  await owner('/inventoryProducts/'+products[0].id+'?updateMask.fieldPaths=quantityPieces','PATCH',{fields:fields({quantityPieces:9})});const repeated=await run();assert.match(repeated.stdout,/already imported; no changes/);assert.equal((await owner('/inventoryProducts/'+products[0].id)).fields.quantityPieces.integerValue,'9');
  const privateBefore=await owner('/inventoryProducts/'+products[0].id);
  await owner('/inventoryViews/'+products[0].id+'?updateMask.fieldPaths=costPaisa','PATCH',{fields:fields({costPaisa:98765})});
  const backfill=(apply=false)=>promisify(execFile)(process.execPath,['--import','tsx',resolve('scripts/backfill-inventory-view.ts'),'--emulator',...(apply?['--apply']:[])],{cwd:process.cwd(),timeout:30000});
  await backfill();assert.equal((await owner('/inventoryViews/'+products[0].id)).fields.quantityPieces.integerValue,'2');
  await backfill(true);const memberView=await owner('/inventoryViews/'+products[0].id);assert.equal(memberView.fields.quantityPieces.integerValue,'9');assert.equal('costPaisa' in memberView.fields,false);assert.deepEqual(await owner('/inventoryProducts/'+products[0].id),privateBefore);
  assert.match((await backfill(true)).stdout,/"viewsChanged":0/);

 }finally{for(const p of products){await owner('/inventoryProducts/'+p.id,'DELETE');await owner('/inventoryViews/'+p.id,'DELETE');await owner('/inventoryMovements/'+p.id+'-0000000001','DELETE');}await owner('/inventoryBrands/'+brandId,'DELETE');await owner('/inventoryImports/'+batchId,'DELETE');await rm(temp,{recursive:true,force:true});}
});
test('admin product create/update/verify are audited and ordinary changes clear verification',async()=>{const c=await setup();await saveInventoryProduct(c.db,c.uid,c.id,0,c.p);await saveInventoryProduct(c.db,c.uid,c.id,1,{...c.p,inventoryVerified:true});assert.equal((await product(c.db,c.id)).inventoryVerified,true);await saveInventoryProduct(c.db,c.uid,c.id,2,{...c.p,quantityPieces:20,inventoryVerified:true,reviewNote:'Keep this review note'});const p=await product(c.db,c.id);assert.equal(p.quantityPieces,20);assert.equal(p.reviewNote,'Keep this review note');assert.equal(p.inventoryVerified,false);assert.equal(p.version,3);const view=(await getDocFromServer(doc(c.db,'inventoryViews',c.id))).data()!;assert.equal(view.quantityPieces,20);assert.equal(view.version,3);assert.equal(view.inventoryVerified,false);assert.equal('costPaisa' in view,false);const audit=(await getDocFromServer(doc(c.db,'inventoryMovements',p.lastMovementId))).data()!;assert.equal(audit.before.quantityPieces,24);assert.equal(audit.before.inventoryVerified,true);assert.equal(audit.after.quantityPieces,20);assert.equal(audit.after.inventoryVerified,false);});
test('salesman and ZIC salesperson cannot view costs or mutate inventory/catalogs',async()=>{const admin=await setup();await saveInventoryProduct(admin.db,admin.uid,admin.id,0,admin.p);for(const role of ['salesman','zic-salesperson']){const c=await client(role);await assert.rejects(getDocFromServer(doc(c.db,'inventoryProducts',admin.id)),denied);await getDocsFromServer(collection(c.db,'inventoryBrands'));await getDocsFromServer(collection(c.db,'inventoryCategories'));await getDocFromServer(doc(c.db,'inventoryViews',admin.id));const view=(await getDocFromServer(doc(admin.db,'inventoryViews',admin.id))).data()!;assert.equal(view.quantityPieces,24);assert.deepEqual(Object.keys(view).sort(),['brandId','categoryId','inventoryVerified','kind','name','piecesPerCarton','quantityPieces','version','volumeMl'].sort());await assert.rejects(getDocsFromServer(collection(c.db,'inventoryMovements')),denied);await assert.rejects(getDocsFromServer(collection(c.db,'inventoryProducts')),denied);await assert.rejects(updateDoc(doc(c.db,'inventoryViews',admin.id),{quantityPieces:999}),denied);await assert.rejects(setDoc(doc(c.db,'inventoryViews',prefix+'forged'),view),denied);await assert.rejects(deleteDoc(doc(c.db,'inventoryViews',admin.id)),denied);await assert.rejects(saveInventoryCatalog(c.db,c.uid,'brands',admin.p.brandId,'Forged brand'),denied);await assert.rejects(updateDoc(doc(c.db,'inventoryCategories',prefix+'category'),{name:'Forged'}),denied);await assert.rejects(saveInventoryCatalog(c.db,c.uid,'categories',prefix+'forbidden','Forbidden'),denied);await assert.rejects(saveInventoryProduct(c.db,c.uid,admin.id,1,admin.p),denied);}});
test('direct stock edits, audit rewrites and deletes are denied',async()=>{const c=await setup();await saveInventoryProduct(c.db,c.uid,c.id,0,c.p);const p=await product(c.db,c.id);await assert.rejects(updateDoc(doc(c.db,'inventoryProducts',c.id),{quantityPieces:999,version:2,updatedAt:serverTimestamp(),updatedBy:c.uid}),denied);await assert.rejects(updateDoc(doc(c.db,'inventoryMovements',p.lastMovementId),{reason:'Rewritten'}),denied);await assert.rejects(deleteDoc(doc(c.db,'inventoryProducts',c.id)),denied);await assert.rejects(deleteDoc(doc(c.db,'inventoryBrands',c.p.brandId)),denied);});
test('stale concurrent stock edits cannot silently overwrite each other',async()=>{const c=await setup();await saveInventoryProduct(c.db,c.uid,c.id,0,c.p);const results=await Promise.allSettled([22,23].map(quantityPieces=>saveInventoryProduct(c.db,c.uid,c.id,1,{...c.p,quantityPieces})));assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal((await product(c.db,c.id)).version,2);await assert.rejects(saveInventoryProduct(c.db,c.uid,c.id,1,c.p),/changed on another device/);});
test('negative imported quantities and source discrepancies remain unverified until resolved',async()=>{const c=await setup();await saveInventoryProduct(c.db,c.uid,c.id,0,{...c.p,quantityPieces:-5});await owner('/inventoryProducts/'+c.id+'?updateMask.fieldPaths=source','PATCH',{fields:fields({source:{batchId:'fixture',row:25,group:'Fixture',description:'Original',quantity:-5,averageCostPaisa:12345,assetValuePaisa:-61725,quantityFormula:'',issues:['Negative stock']}})});
 await assert.rejects(saveInventoryProduct(c.db,c.uid,c.id,1,{...c.p,quantityPieces:-5,inventoryVerified:true}),/negative|discrepancies/);await saveInventoryProduct(c.db,c.uid,c.id,1,{...c.p,quantityPieces:5,reviewNote:'Counted 5; source sign wrong'});await saveInventoryProduct(c.db,c.uid,c.id,2,{...c.p,quantityPieces:5,reviewNote:'Counted 5; source sign wrong',inventoryVerified:true});assert.equal((await product(c.db,c.id)).inventoryVerified,true);});
test('verification and source protection hold even for a forged client batch',async()=>{const c=await setup();await saveInventoryProduct(c.db,c.uid,c.id,0,c.p);const before=await product(c.db,c.id),movementId=c.id+'-forge',after={...before,quantityPieces:999,inventoryVerified:true,version:2,lastMovementId:movementId,updatedAt:serverTimestamp(),updatedBy:c.uid};let b=writeBatch(c.db);b.set(doc(c.db,'inventoryProducts',c.id),after);b.set(doc(c.db,'inventoryMovements',movementId),{productId:c.id,before,after,createdAt:serverTimestamp(),createdBy:c.uid});await assert.rejects(b.commit(),denied);b=writeBatch(c.db);const tampered={...after,inventoryVerified:false,source:{issues:[]}};b.set(doc(c.db,'inventoryProducts',c.id),tampered);b.set(doc(c.db,'inventoryMovements',movementId),{productId:c.id,before,after:tampered,createdAt:serverTimestamp(),createdBy:c.uid});await assert.rejects(b.commit(),denied);});
test('product-scoped history reads only its records in latest-version order',async()=>{const c=await setup();await saveInventoryProduct(c.db,c.uid,c.id,0,c.p);await saveInventoryProduct(c.db,c.uid,c.id,1,{...c.p,quantityPieces:23});const history=await getDocsFromServer(query(collection(c.db,'inventoryMovements'),where('productId','==',c.id),orderBy('__name__','desc'),limit(20)));assert.ok(history.docs.every(d=>!('reason' in d.data())));assert.deepEqual(history.docs.map(d=>d.data().after.version),[2,1]);assert.equal(history.docs[0].data().after.version,2);});

test('even admins cannot modify a member view independently or attach cost fields',async()=>{const c=await setup();await saveInventoryProduct(c.db,c.uid,c.id,0,c.p);await assert.rejects(updateDoc(doc(c.db,'inventoryViews',c.id),{quantityPieces:999}),denied);await assert.rejects(updateDoc(doc(c.db,'inventoryViews',c.id),{costPaisa:12345}),denied);});
test('a valid private correction must atomically publish the exact cost-free stock view',async()=>{
 const c=await setup();await saveInventoryProduct(c.db,c.uid,c.id,0,c.p);const before=await product(c.db,c.id),movementId=c.id+'-0000000002',after={...before,quantityPieces:21,version:2,lastMovementId:movementId,updatedAt:serverTimestamp(),updatedBy:c.uid};
 const {id,...view}=inventoryView({id:c.id,...after} as any);
 for(const leak of [false,true]){const batch=writeBatch(c.db);batch.set(doc(c.db,'inventoryProducts',c.id),after);batch.set(doc(c.db,'inventoryMovements',movementId),{productId:c.id,before,after,createdAt:serverTimestamp(),createdBy:c.uid});if(leak)batch.set(doc(c.db,'inventoryViews',c.id),{...view,costPaisa:12345});await assert.rejects(batch.commit(),denied);}
 assert.equal((await product(c.db,c.id)).quantityPieces,24);await saveInventoryProduct(c.db,c.uid,c.id,1,{...c.p,quantityPieces:21});assert.equal((await getDocFromServer(doc(c.db,'inventoryViews',c.id))).data()!.quantityPieces,21);
});

test('only admins toggle frequently used with audited safe views while preserving verified FIFO stock; salespeople cannot change it',async()=>{
 const c=await setup();await saveInventoryProduct(c.db,c.uid,c.id,0,c.p);await saveInventoryProduct(c.db,c.uid,c.id,1,{...c.p,inventoryVerified:true});
 const fifo={layers:[{id:'opening',date:'2026-11-28',pieces:24,costPaisa:296280}],totalCostPaisa:296280};await owner('/inventoryProducts/'+c.id+'?updateMask.fieldPaths=fifo','PATCH',{fields:fields({fifo})});const before=await product(c.db,c.id);
 await setInventoryFrequentlyUsed(c.db,c.uid,c.id,2,true);const after=await product(c.db,c.id);assert.equal(after.frequentlyUsed,true);assert.equal(after.inventoryVerified,true);assert.deepEqual(after.fifo,before.fifo);assert.equal(after.costPaisa,before.costPaisa);assert.equal(after.quantityPieces,before.quantityPieces);assert.equal(after.version,3);
 const sales=await client('salesman'),view=(await getDocFromServer(doc(sales.db,'inventoryViews',c.id))).data()!;assert.equal(view.frequentlyUsed,true);assert.equal('costPaisa' in view,false);assert.equal('fifo' in view,false);
 for(const role of ['salesman','zic-salesperson']){const member=await client(role);await assert.rejects(setInventoryFrequentlyUsed(member.db,member.uid,c.id,3,false),denied);await assert.rejects(updateDoc(doc(member.db,'inventoryViews',c.id),{frequentlyUsed:false}),denied);}
 await setInventoryFrequentlyUsed(c.db,c.uid,c.id,3,false);assert.equal((await product(c.db,c.id)).frequentlyUsed,false);await assert.rejects(setInventoryFrequentlyUsed(c.db,c.uid,c.id,3,true),/changed/);
 const accountant=await client('accountant');await assert.rejects(setInventoryFrequentlyUsed(accountant.db,accountant.uid,c.id,4,true));await setInventoryFrequentlyUsed(c.db,c.uid,c.id,4,true);assert.equal((await product(c.db,c.id)).inventoryVerified,true);const audit=(await getDocFromServer(doc(c.db,'inventoryMovements',c.id+'-0000000005'))).data()!;assert.equal('reason' in audit,false);assert.equal(audit.after.frequentlyUsed,true);
});

test('the retired reason field cannot be reintroduced in an otherwise valid inventory audit',async()=>{
 const c=await setup();await saveInventoryProduct(c.db,c.uid,c.id,0,c.p);const before=await product(c.db,c.id),movementId=c.id+'-0000000002',next={...before,quantityPieces:23,version:2,lastMovementId:movementId,updatedBy:c.uid,updatedAt:serverTimestamp()},batch=writeBatch(c.db);
 batch.set(doc(c.db,'inventoryProducts',c.id),next);const {id:_,...view}=inventoryView({id:c.id,...next} as any);batch.set(doc(c.db,'inventoryViews',c.id),view);batch.set(doc(c.db,'inventoryMovements',movementId),{productId:c.id,before,after:next,reason:'Retired free-text field',createdBy:c.uid,createdAt:serverTimestamp()});await assert.rejects(batch.commit(),denied);assert.equal((await product(c.db,c.id)).version,1);
});

test('reason cleanup removes legacy text in business and test audits while preserving review notes and every other field',async()=>{
 const c=await setup();await saveInventoryProduct(c.db,c.uid,c.id,0,{...c.p,reviewNote:'Retain the current review note'});const original=await owner('/inventoryProducts/'+c.id),first='/inventoryMovements/'+c.id+'-0000000001',testPath='/testWorkspaces/cleanup-fixture/runs/'+randomUUID()+'/inventoryMovements/'+c.id;
 await owner(first+'?updateMask.fieldPaths=reason','PATCH',{fields:fields({reason:'Old reason to remove'})});const audit=(await owner(first)).fields;await owner(testPath,'PATCH',{fields:audit});const paginationIds=Array.from({length:203},(_,i)=>c.id+'-cleanup-'+String(i).padStart(3,'0'));await owner(':commit','POST',{writes:paginationIds.map(id=>({update:{name:`projects/${localProject}/databases/(default)/documents/inventoryMovements/${id}`,fields:audit}}))});
 try{const run=()=>promisify(execFile)(process.execPath,[resolve('scripts/remove-inventory-reasons.mjs'),'--emulator','--apply'],{cwd:process.cwd(),timeout:30000});const result=await run();assert.match(result.stdout,/Deleted .* stored reason fields/);const expected={...audit};delete expected.reason;assert.deepEqual((await owner(first)).fields,expected);assert.deepEqual((await owner(testPath)).fields,expected);assert.deepEqual((await owner('/inventoryMovements/'+paginationIds.at(-1))).fields,expected);assert.deepEqual(await owner('/inventoryProducts/'+c.id),original);assert.match((await run()).stdout,/Deleted 0 stored reason fields/);}finally{await owner(testPath,'DELETE');}
});


test('one verification transaction preserves exact legacy text and FIFO and rejects stale or unauthorized repeated requests',async()=>{
 const c=await setup();await saveInventoryProduct(c.db,c.uid,c.id,0,c.p);
 const fifo={layers:[{id:'later',date:'2026-11-29',order:'20',pieces:12,costPaisa:148140},{id:'opening',date:'2026-11-28',order:'00',pieces:12,costPaisa:148140}],totalCostPaisa:296280};
 await owner('/inventoryProducts/'+c.id+'?updateMask.fieldPaths=name&updateMask.fieldPaths=reviewNote&updateMask.fieldPaths=fifo','PATCH',{fields:fields({name:'Fixture  0.7L x12 ',reviewNote:'  Counted stock. Keep these spaces.  ',fifo})});
 const before=await product(c.db,c.id),result=await setInventoryVerified(c.db,c.uid,c.id,1,true),verified=await product(c.db,c.id);
 assert.equal(result.inventoryVerified,true);assert.equal(result.version,2);assert.equal(verified.inventoryVerified,true);assert.equal(verified.version,2);
 for(const key of ['name','reviewNote','fifo','costPaisa','quantityPieces','costBasis','source','createdBy','createdAt'])assert.deepEqual(verified[key],before[key],key);
 const audit=(await getDocFromServer(doc(c.db,'inventoryMovements',verified.lastMovementId))).data()!;assert.deepEqual(audit.before,before);assert.deepEqual(audit.after,verified);assert.equal('reason' in audit,false);
 assert.equal((await getDocFromServer(doc(c.db,'inventoryViews',c.id))).data()!.inventoryVerified,true);
 await assert.rejects(setInventoryVerified(c.db,c.uid,c.id,1,true),/changed/);assert.equal((await product(c.db,c.id)).version,2);
 for(const role of ['salesman','zic-salesperson']){const member=await client(role);await assert.rejects(setInventoryVerified(member.db,member.uid,c.id,2,false),denied);}
 const accountant=await client('accountant');await assert.rejects(setInventoryVerified(accountant.db,accountant.uid,c.id,2,false));await setInventoryVerified(c.db,c.uid,c.id,2,false);assert.equal((await product(c.db,c.id)).inventoryVerified,false);await setInventoryVerified(c.db,c.uid,c.id,3,true);assert.equal((await product(c.db,c.id)).inventoryVerified,true);
});

test('verification exposes missing stock data and rejects changes after a concurrent stock correction',async()=>{
 const c=await setup();await saveInventoryProduct(c.db,c.uid,c.id,0,{...c.p,piecesPerCarton:null});await assert.rejects(setInventoryVerified(c.db,c.uid,c.id,1,true),/pieces per carton/);assert.equal((await product(c.db,c.id)).version,1);
 await saveInventoryProduct(c.db,c.uid,c.id,1,{...c.p,quantityPieces:23});await assert.rejects(setInventoryVerified(c.db,c.uid,c.id,1,true),/changed/);assert.equal((await product(c.db,c.id)).quantityPieces,23);assert.equal((await product(c.db,c.id)).inventoryVerified,false);
});


test('opening correction is atomic, isolated, audited and idempotent even after later stock changes',async()=>{
 const c=await client(),scope='testWorkspaces/'+c.uid+'/runs/opening-correction-'+randomUUID(),temp=await mkdtemp(join(tmpdir(),'opening-correction-')),sourceFile=join(temp,'fixture.xlsx'),planFile=join(temp,'plan.json'),source=Buffer.from('Synthetic opening workbook');await writeFile(sourceFile,source);
 const sourceSha256=createHash('sha256').update(source).digest('hex'),stamp={timestampValue:'2026-11-28T00:00:00Z'},brand={name:'Fixture Oil',categoryId:''};
 const base={name:'Keep product',brandId:'fixture-brand',categoryId:'',kind:'fluid',volumeMl:1000,piecesPerCarton:4,quantityPieces:8,costPaisa:100000,costBasis:'piece',inventoryVerified:false,reviewNote:'Keep the blank-row note',source:null,version:1,lastMovementId:'old',createdBy:'fixture-admin',updatedBy:'fixture-admin'};
 async function seed(path:string,data:any){await owner('/'+scope+'/'+path,'PATCH',{fields:fields(data)});}
 const rootCash=await owner('/cashAccounts/cash');
 try{
  await seed('users/fixture-admin',{role:'admin',name:'Fixture Admin',active:true});await seed('inventoryBrands/fixture-brand',brand);
  for(const id of ['keep','count','retired']){const data={...base,name:id+' product'},raw={...fields(data),createdAt:stamp,updatedAt:stamp};await owner('/'+scope+'/inventoryProducts/'+id,'PATCH',{fields:raw});const {id:_,...view}=inventoryView({id,...data} as any);await seed('inventoryViews/'+id,view);}
  const row=(excelRow:number,product:string,existingId:string|null,quantityKind:string,cartons:number,pieces:number,extra:any={})=>({excelRow,brand:'Fixture Oil',product,existingId,quantityKind,quantityInput:quantityKind==='keep-existing'?null:'1C + 2P',cartons,pieces,piecesPerCarton:4,costPaisa:5000,inventoryVerified:true,...extra});
  const plan={schemaVersion:1,status:'owner-confirmed',sourceFile,sourceSha256,openingDate:'2026-11-28',counts:{sourceProducts:4},confirmed:{bareNumbersArePieces:true,newCostsArePerPiece:true,amFilterCostPaisa:24073,amFilterPiecesPerCarton:20,brakeFluid500mlCostPaisa:50000},rows:[row(6,'keep product','keep','keep-existing',0,0),row(7,'count product','count','cartons-and-pieces',1,2),row(8,'AM Filters',null,'cartons-and-pieces',19,9,{brand:'AM',piecesPerCarton:null,costPaisa:null,quantityInput:'19C + 9P'}),row(9,'Brake Fluid DOT-3 24 x 500ml',null,'cartons-and-pieces',0,1,{piecesPerCarton:24,quantityInput:'1P',inventoryVerified:false})],remove:[{id:'retired'}]};await writeFile(planFile,JSON.stringify(plan));
  const run=(apply=false)=>promisify(execFile)(process.execPath,['--import','tsx',resolve('scripts/correct-opening-inventory.ts'),planFile,'--emulator','--fixture-prefix='+scope,...(apply?['--apply']:[])],{cwd:process.cwd(),timeout:30000});
  const before=await owner('/'+scope+'/inventoryProducts/keep');assert.match((await run()).stdout,/Preflight passed/);assert.deepEqual(await owner('/'+scope+'/inventoryProducts/keep'),before);
  await seed('inventoryMovements/count-0000000002',{collision:true});await assert.rejects(run(true),/Opening correction request failed/);assert.deepEqual(await owner('/'+scope+'/inventoryProducts/keep'),before);assert.ok(await owner('/'+scope+'/inventoryProducts/retired'));await owner('/'+scope+'/inventoryMovements/count-0000000002','DELETE');
  assert.match((await run(true)).stdout,/Verified atomic opening correction: 4 products, 3 verified, 1 not verified/);const kept=await owner('/'+scope+'/inventoryProducts/keep'),count=await owner('/'+scope+'/inventoryProducts/count');assert.deepEqual(kept.fields.createdAt,before.fields.createdAt);assert.equal(kept.fields.quantityPieces.integerValue,'8');assert.equal(kept.fields.reviewNote.stringValue,'Keep the blank-row note');assert.equal(count.fields.quantityPieces.integerValue,'6');assert.equal(await owner('/'+scope+'/inventoryProducts/retired'),null);assert.equal(await owner('/'+scope+'/inventoryViews/retired'),null);
  const all=await owner('/'+scope+':runQuery','POST',{structuredQuery:{from:[{collectionId:'inventoryProducts'}]}}),products=all.filter((r:any)=>r.document).map((r:any)=>r.document);assert.equal(products.length,4);const am=products.find((d:any)=>d.fields.name.stringValue==='AM Filters'),brake=products.find((d:any)=>d.fields.name.stringValue.includes('Brake Fluid'));assert.equal(am.fields.quantityPieces.integerValue,'389');assert.equal(am.fields.costPaisa.integerValue,'24073');assert.equal(brake.fields.costPaisa.integerValue,'50000');
  const marker=await owner('/'+scope+'/inventoryImports/opening-correction-2026-11-28-'+sourceSha256.slice(0,12));assert.equal(marker.fields.removedProducts.arrayValue.values[0].mapValue.fields.productId.stringValue,'retired');assert.equal(marker.fields.summary.mapValue.fields.products.integerValue,'4');assert.deepEqual(await owner('/cashAccounts/cash'),rootCash);
  await owner('/'+scope+'/inventoryProducts/count?updateMask.fieldPaths=quantityPieces','PATCH',{fields:fields({quantityPieces:4})});await seed('inventoryOperations/later-sale',{kind:'sale'});assert.match((await run(true)).stdout,/already applied; no records changed/);assert.equal((await owner('/'+scope+'/inventoryProducts/count')).fields.quantityPieces.integerValue,'4');
 }finally{
  for(const collectionId of ['inventoryProducts','inventoryViews','inventoryBrands','inventoryMovements','inventoryImports','users','inventoryOperations']){const rows=await owner('/'+scope+':runQuery','POST',{structuredQuery:{from:[{collectionId}]}});for(const row of rows??[])if(row.document)await owner('/'+row.document.name.split('/documents/')[1],'DELETE');}
  await rm(temp,{recursive:true,force:true});
 }
});

test('Hassan and Tajammul can read every brand without purchase costs',async()=>{
 const admin=await setup(),hassan=await client('zic-salesperson'),sales=await client('salesman'),previous=await owner('/inventoryBrands/zic'),zicId=prefix+'zic-only';productIds.push(zicId);
 try{
  await saveInventoryCatalog(admin.db,admin.uid,'brands','zic','ZIC');await saveInventoryProduct(admin.db,admin.uid,admin.id,0,admin.p);await saveInventoryProduct(admin.db,admin.uid,zicId,0,{...admin.p,brandId:'zic',name:'ZIC only product'});
  assert.equal((await getDocFromServer(doc(hassan.db,'inventoryViews',zicId))).data()!.brandId,'zic');assert.ok((await getDocFromServer(doc(hassan.db,'inventoryViews',admin.id))).exists());const hassanViews=await getDocsFromServer(collection(hassan.db,'inventoryViews'));assert.ok(hassanViews.docs.some(d=>d.id===zicId)&&hassanViews.docs.some(d=>d.id===admin.id));
  const visible=await getDocsFromServer(query(collection(hassan.db,'inventoryViews'),where('brandId','==','zic')));assert.ok(visible.docs.some(d=>d.id===zicId));assert.ok(visible.docs.every(d=>d.data().brandId==='zic'));
  assert.ok((await getDocFromServer(doc(hassan.db,'inventoryBrands',admin.p.brandId))).exists());assert.equal((await getDocsFromServer(query(collection(hassan.db,'inventoryBrands'),where(documentId(),'==','zic')))).size,1);await getDocsFromServer(collection(hassan.db,'inventoryBrands'));await assert.rejects(getDocFromServer(doc(hassan.db,'inventoryProducts',zicId)),denied);
  const all=await getDocsFromServer(collection(sales.db,'inventoryViews'));assert.ok(all.docs.some(d=>d.id===zicId)&&all.docs.some(d=>d.id===admin.id));
 }finally{if(previous)await owner('/inventoryBrands/zic','PATCH',{fields:previous.fields});else await owner('/inventoryBrands/zic','DELETE');}
});


test('Office allocations and transfers conserve stock, retain FIFO/costs, publish safe quantities, and reject stale or unauthorized changes',async()=>{
 const c=await setup(),created=await saveInventoryProduct(c.db,c.uid,c.id,0,c.p);
 const moved=await setOfficeStock(c.db,c.uid,c.id,created.version,8);
 assert.equal(moved.officePieces,8);assert.equal(moved.quantityPieces,24);assert.equal(moved.costPaisa,created.costPaisa);
 assert.deepEqual(moved.fifo,created.fifo);assert.equal(moved.inventoryVerified,created.inventoryVerified);
 const published=(await getDocFromServer(doc(c.db,'inventoryViews',c.id))).data()!;
 assert.equal(published.officePieces,8);assert.equal('costPaisa' in published,false);
 await assert.rejects(setOfficeStock(c.db,c.uid,c.id,created.version,10),/changed/);
 await assert.rejects(setOfficeStock(c.db,c.uid,c.id,moved.version,25),/Office pieces/);
 const transferred=await setOfficeStock(c.db,c.uid,c.id,moved.version,3);assert.equal(transferred.quantityPieces,24);
 const staff=await client('salesman');
 await assert.rejects(setOfficeStock(staff.db,staff.uid,c.id,transferred.version,4),denied);
 const unchanged=await saveInventoryProduct(c.db,c.uid,c.id,transferred.version,{...c.p,name:'Renamed product'});
 assert.equal(unchanged.officePieces,3);
 const movement=(await getDocFromServer(doc(c.db,'inventoryMovements',moved.lastMovementId))).data()!;
 assert.equal(movement.before.quantityPieces,movement.after.quantityPieces);assert.equal(movement.after.officePieces,8);
});
