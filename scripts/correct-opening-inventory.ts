// Trusted opening correction. Default: preflight only. Normal app clients cannot
// rewrite source provenance or remove products; this records their prior state.
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import {basename} from 'node:path';
import assert from 'node:assert/strict';
import {correctedOpening,inventoryView,type OpeningPlan} from '../lib/inventory-opening-correction';
import type {InventoryBrand,InventoryProduct} from '../lib/inventory';
async function main(){
const file=process.argv[2];if(!file||file.startsWith('--'))throw Error('Pass the reviewed private opening-correction plan.');
const plan=JSON.parse(await readFile(file,'utf8')) as OpeningPlan,apply=process.argv.includes('--apply'),emulator=process.argv.includes('--emulator');
const fixture=process.argv.find(a=>a.startsWith('--fixture-prefix='))?.slice('--fixture-prefix='.length)??'';
if(fixture&&(!emulator||!/^testWorkspaces\/[A-Za-z0-9_-]+\/runs\/[A-Za-z0-9_-]+$/.test(fixture)))throw Error('Fixture scopes are allowed only in the demo emulator.');
if(createHash('sha256').update(await readFile(plan.sourceFile)).digest('hex')!==plan.sourceSha256)throw Error('The workbook changed. Reconcile its latest contents before importing.');
const confirmationHash=createHash('sha256').update(JSON.stringify(plan.confirmed)).digest('hex'),project=emulator?'demo-recovery':'credit-recovery-88d3b';
let token='owner';if(!emulator){const require=createRequire(process.cwd()+'/package.json'),config=JSON.parse(await readFile(process.env.RECOVERY_FIREBASE_CONFIG||(process.env.XDG_CONFIG_HOME||homedir()+'/.config')+'/configstore/firebase-tools.json','utf8'));token=(await require('firebase-tools/lib/auth').getAccessToken(config.tokens.refresh_token,[])).access_token;}
const documentRoot=`projects/${project}/databases/(default)/documents`,url=(emulator?'http://127.0.0.1:18080':'https://firestore.googleapis.com')+'/v1/'+documentRoot;
const name=(path:string)=>documentRoot+'/'+(fixture?fixture+'/':'')+path;
async function api(path:string,body:unknown){const r=await fetch(url+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});if(!r.ok)throw Error('Opening correction request failed: '+r.status);return r.json();}
function decode(v:any):any{if('nullValue'in v)return null;if('stringValue'in v)return v.stringValue;if('integerValue'in v)return Number(v.integerValue);if('doubleValue'in v)return v.doubleValue;if('booleanValue'in v)return v.booleanValue;if('timestampValue'in v)return v.timestampValue;if('arrayValue'in v)return (v.arrayValue.values??[]).map(decode);if('mapValue'in v)return Object.fromEntries(Object.entries(v.mapValue.fields??{}).map(([k,v])=>[k,decode(v)]));throw Error('Unsupported source field.');}
function encode(v:any):any{if(v===null)return {nullValue:null};if(typeof v==='string')return {stringValue:v};if(typeof v==='boolean')return {booleanValue:v};if(typeof v==='number'){if(!Number.isSafeInteger(v))throw Error('Noninteger stock or paisa value.');return {integerValue:String(v)};}if(Array.isArray(v))return {arrayValue:{values:v.map(encode)}};if(v&&typeof v==='object')return {mapValue:{fields:Object.fromEntries(Object.entries(v).filter(([,v])=>v!==undefined).map(([k,v])=>[k,encode(v)]))}};throw Error('Unsupported output field.');}
// Protobuf omits empty list/map properties; compare their typed values rather
// than treating {} versus {values:[]} as different inventory data.
function canonical(v:any):any{if('arrayValue'in v)return {arrayValue:(v.arrayValue.values??[]).map(canonical)};if('mapValue'in v)return {mapValue:Object.fromEntries(Object.entries(v.mapValue.fields??{}).map(([k,v])=>[k,canonical(v)]))};if('timestampValue'in v){const m=v.timestampValue.match(/^(.*?)(?:\.(\d+))?Z$/);return {timestampValue:m?m[1]+'.'+(m[2]??'').padEnd(9,'0')+'Z':v.timestampValue};}return v;}
const batchId='opening-correction-'+plan.openingDate+'-'+plan.sourceSha256.slice(0,12),marker=name('inventoryImports/'+batchId);
const transaction=(await api(':beginTransaction',{options:apply?{readWrite:{}}:{readOnly:{}}})).transaction;let finished=false;
try{
 const existing=(await api(':batchGet',{documents:[marker],transaction})).find((r:any)=>r.found)?.found;
 if(existing){if(existing.fields.sourceSha256.stringValue!==plan.sourceSha256||existing.fields.confirmationHash.stringValue!==confirmationHash)throw Error('This workbook was imported with different confirmations. Prepare a new reconciliation.');console.log('Opening correction already applied; no records changed.');}
 else{
  async function query(collectionId:string,extra:Record<string,unknown>={}){const rows=await api((fixture?'/'+fixture:'')+':runQuery',{transaction,structuredQuery:{from:[{collectionId}],...extra}});return rows.filter((r:any)=>r.document).map((r:any)=>r.document);}
  const results=await Promise.allSettled([query('inventoryProducts'),query('inventoryViews'),query('inventoryBrands'),query('inventoryOperations'),query('saleCosts'),query('vendorEntries'),query('entries',{select:{fields:['status','itemsJson'].map(fieldPath=>({fieldPath}))},where:{unaryFilter:{field:{fieldPath:'itemsJson'},op:'IS_NOT_NULL'}}}),query('users',{where:{fieldFilter:{field:{fieldPath:'role'},op:'EQUAL',value:{stringValue:'admin'}}}})]);
  const failed=results.find(r=>r.status==='rejected');if(failed?.status==='rejected')throw failed.reason;
  const [privateDocs,viewDocs,brandDocs,operations,costs,vendorEntries,stockEntries,users]=results.map(r=>(r as PromiseFulfilledResult<any>).value);
  if(operations.length||costs.length||vendorEntries.some((d:any)=>decode({mapValue:{fields:d.fields}}).kind==='purchase')||stockEntries.some((d:any)=>d.fields.status?.stringValue!=='cancelled'))throw Error('Inventory-linked trading now exists. No opening replacement was made; reconcile trading first.');
  const admins=users.filter((d:any)=>d.fields.active?.booleanValue===true);if(admins.length!==1)throw Error('Expected one active admin to attribute this opening correction.');const uid=admins[0].name.split('/').at(-1);
  const products=privateDocs.map((d:any)=>({id:d.name.split('/').at(-1),...decode({mapValue:{fields:d.fields}})})) as InventoryProduct[],brands=brandDocs.map((d:any)=>({id:d.name.split('/').at(-1),...decode({mapValue:{fields:d.fields}})})) as InventoryBrand[];
  assert.deepEqual(privateDocs.map((d:any)=>d.name.split('/').at(-1)).sort(),viewDocs.map((d:any)=>d.name.split('/').at(-1)).sort(),'Product and public-view lists differ; investigate before importing.');
  const correction=correctedOpening(plan,products,brands),byId=new Map(privateDocs.map((d:any)=>[d.name.split('/').at(-1),d])),views=new Map(viewDocs.map((d:any)=>[d.name.split('/').at(-1),d]));
  console.log(JSON.stringify({mode:apply?'apply':'dry-run',batchId,...correction.summary},null,2));
  if(apply){
   const stamp={timestampValue:new Date().toISOString()},writes:any[]=[],expected:any[]=[];
   for(const brand of correction.newBrands){const {id,...data}=brand;writes.push({update:{name:name('inventoryBrands/'+id),fields:{...encode({...data,updatedBy:uid}).mapValue.fields,updatedAt:stamp}},currentDocument:{exists:false}});}
   for(const p of correction.products){const before:any=byId.get(p.id),{id,...record}=p;const fields={...encode({...record,createdBy:before?record.createdBy:uid,updatedBy:uid}).mapValue.fields,createdAt:before?.fields.createdAt??stamp,updatedAt:stamp};
    writes.push({update:{name:name('inventoryProducts/'+id),fields},currentDocument:before?{updateTime:before.updateTime}:{exists:false}});
    const {id:_,...view}=inventoryView(p),publicFields=encode(view).mapValue.fields,oldView:any=views.get(id);writes.push({update:{name:name('inventoryViews/'+id),fields:publicFields},currentDocument:oldView?{updateTime:oldView.updateTime}:{exists:false}});
    writes.push({update:{name:name('inventoryMovements/'+p.lastMovementId),fields:{productId:{stringValue:id},before:{mapValue:{fields:before?.fields??{}}},after:{mapValue:{fields}},createdAt:stamp,createdBy:{stringValue:uid}}},currentDocument:{exists:false}});
    expected.push({name:name('inventoryProducts/'+id),fields},{name:name('inventoryViews/'+id),fields:publicFields});
   }
   for(const p of correction.removed){const original:any=byId.get(p.id),view:any=views.get(p.id);writes.push({delete:original.name,currentDocument:{updateTime:original.updateTime}},{delete:view.name,currentDocument:{updateTime:view.updateTime}});}
   const fields={...encode({sourceSha256:plan.sourceSha256,confirmationHash,confirmations:plan.confirmed,sourceWorkbook:basename(plan.sourceFile),openingDate:plan.openingDate,summary:correction.summary,rows:correction.references,createdBy:uid}).mapValue.fields,createdAt:stamp,removedProducts:{arrayValue:{values:correction.removed.map(p=>{const d:any=byId.get(p.id);return {mapValue:{fields:{productId:{stringValue:p.id},before:{mapValue:{fields:d.fields}},previousUpdateTime:{timestampValue:d.updateTime}}}};})}}};
   writes.push({update:{name:marker,fields},currentDocument:{exists:false}});if(writes.length>500)throw Error('Opening correction exceeds the supported atomic write count.');
   await writeFile(file+'.applied-backup.json',JSON.stringify({project,fixture,batchId,beforeProducts:privateDocs,beforeViews:viewDocs,writes},null,2),{mode:0o600});
   await api(':commit',{transaction,writes});finished=true;
   for(let start=0;start<expected.length;start+=100){const page=expected.slice(start,start+100),read=await api(':batchGet',{documents:page.map((d:any)=>d.name)}),found=new Map(read.filter((r:any)=>r.found).map((r:any)=>[r.found.name,r.found]));for(const d of page){assert.ok(found.has(d.name),'Opening product/read-only-view is missing.');assert.deepEqual(canonical({mapValue:{fields:(found.get(d.name) as any).fields}}),canonical({mapValue:{fields:d.fields}}),'Opening product/read-only-view verification failed.');}}
   if(correction.removed.length){const deleted=await api(':batchGet',{documents:correction.removed.flatMap(p=>[name('inventoryProducts/'+p.id),name('inventoryViews/'+p.id)])});if(deleted.some((r:any)=>r.found))throw Error('A removed product remains active.');}
   console.log(`Verified atomic opening correction: ${correction.products.length} products, ${correction.summary.verified} verified, ${correction.summary.notVerified} not verified. Retailers, entries, vendors and cash were not modified.`);
  }else console.log('Preflight passed. No database records changed.');
 }
}finally{if(!finished)await api(':rollback',{transaction}).catch(()=>{});}

}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
