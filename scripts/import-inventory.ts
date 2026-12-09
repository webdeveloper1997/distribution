// Trusted, create-only opening import. Does not touch retailers, sales or cash.
// Prepare/review the private plan first. Dry-run is the default and uses no network.
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {validateInventory,inventoryFields,inventoryView,type InventoryBrand,type InventoryProduct} from '../lib/inventory';
type Plan={schemaVersion:number;batchId:string;sourceSha256:string;businessDate:string;brands:InventoryBrand[];products:InventoryProduct[];blockers:string[];ownerConfirmedUnits:boolean};
async function main(){
 const path=process.argv[2];if(!path||path.startsWith('--'))throw Error('Pass the private inventory plan path. Default is dry-run; --apply writes production or --emulator writes demo data.');
 const plan=JSON.parse(await readFile(path,'utf8')) as Plan,apply=process.argv.includes('--apply'),emulator=process.argv.includes('--emulator');
 if(plan.schemaVersion!==1||plan.products.length!==79||!/^stock-2026-11-28-[a-f0-9]{12}$/.test(plan.batchId)||!(/^[a-f0-9]{64}$/.test(plan.sourceSha256)))throw Error('Unexpected import manifest.');
 if(new Set(plan.products.map(p=>p.id)).size!==79||new Set(plan.products.map(p=>p.source?.row)).size!==79)throw Error('Duplicate source rows.');
 if(plan.brands.some(b=>!b.id||!b.name||b.name==='AM FILTERS'))throw Error('Invalid brands.');
 for(const p of plan.products){validateInventory(inventoryFields(p),p.source);if(!/^opening-20261128-r\d{3}$/.test(p.id)||p.source?.batchId!==plan.batchId||p.inventoryVerified||!plan.brands.some(b=>b.id===p.brandId))throw Error('Invalid import product '+p.id);}
 const report={products:plan.products.length,brands:plan.brands.map(b=>b.name),allUnverified:true,sourceDiscrepancyRows:plan.products.filter(p=>p.source?.issues.length).map(p=>p.source!.row),missingCartonRows:plan.products.filter(p=>!p.piecesPerCarton).map(p=>p.source!.row),blockers:plan.blockers,ready:plan.ownerConfirmedUnits&&plan.blockers.length===0};
 console.log(JSON.stringify(report,null,2));if(!apply)return;
 if(!report.ready)throw Error('Live import is pending owner unit/discrepancy confirmation.');
 const project=emulator?'demo-recovery':'credit-recovery-88d3b',base=`projects/${project}/databases/(default)/documents`,root=(emulator?'http://127.0.0.1:18080':'https://firestore.googleapis.com')+'/v1/'+base;
 let token='owner';
 if(!emulator){const require=createRequire(process.cwd()+'/package.json'),{getAccessToken}=require('firebase-tools/lib/auth');const config=JSON.parse(await readFile(process.env.RECOVERY_FIREBASE_CONFIG||'/tmp/recovery-firebase/configstore/firebase-tools.json','utf8'));token=(await getAccessToken(config.tokens.refresh_token,[])).access_token;}
 async function api(path:string,method='GET',body?:unknown){const response=await fetch(root+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});if(response.status===404)return null;const result=await response.json();if(!response.ok)throw Error('Firestore '+response.status+': '+result.error?.message);return result;}
 const previous=await api('/inventoryImports/'+plan.batchId);if(previous){if(previous.fields.sourceSha256.stringValue!==plan.sourceSha256)throw Error('Import identity mismatch.');console.log('This workbook was already imported; no changes made.');return;}
 const selectedAdmin=process.env.RECOVERY_INVENTORY_ADMIN_UID;
 if(selectedAdmin?.includes('/'))throw Error('Invalid admin UID.');
 const members=selectedAdmin?{documents:[await api('/users/'+selectedAdmin)]}:await api('/users?pageSize=100'),admins=members?.documents?.filter((d:any)=>d?.fields.role?.stringValue==='admin'&&d.fields.active?.booleanValue===true)??[];if(admins.length!==1)throw Error('Expected one active admin to attribute the opening import; set RECOVERY_INVENTORY_ADMIN_UID if there are multiple.');const uid=admins[0].name.split('/').at(-1);
 const existing=await api('/inventoryProducts?pageSize=1');if(existing?.documents?.length)throw Error('Inventory already exists; refusing to add another opening import.');
 function encode(value:unknown):any{if(value===null)return {nullValue:null};if(typeof value==='boolean')return {booleanValue:value};if(typeof value==='number'){if(!Number.isSafeInteger(value))throw Error('Noninteger import value');return {integerValue:String(value)};}if(typeof value==='string')return {stringValue:value};if(Array.isArray(value))return {arrayValue:{values:value.map(encode)}};if(typeof value==='object')return {mapValue:{fields:Object.fromEntries(Object.entries(value!).map(([k,v])=>[k,encode(v)]))}};throw Error('Unsupported import value');}
 // One timestamp for exact matching product/audit snapshots in a single commit.
 const stamp={timestampValue:new Date().toISOString()},writes:any[]=[];
 function write(path:string,data:unknown,timestamps:string[]=[]){const fields=encode(data).mapValue.fields;for(const key of timestamps)fields[key]=stamp;writes.push({update:{name:base+'/'+path,fields},currentDocument:{exists:false}});return fields;}
 for(const {id,...brand} of plan.brands)write('inventoryBrands/'+id,{...brand,updatedBy:uid},['updatedAt']);
 for(const p of plan.products){const movementId=p.id+'-0000000001',record={...inventoryFields(p),source:p.source,version:1,lastMovementId:movementId,createdBy:uid,updatedBy:uid};const after=write('inventoryProducts/'+p.id,record,['createdAt','updatedAt']);const {id,...view}=inventoryView({...p,version:1});write('inventoryViews/'+id,view);const audit=write('inventoryMovements/'+movementId,{productId:p.id,before:{},after:{},createdBy:uid},['createdAt']);audit.after={mapValue:{fields:after}};}
 write('inventoryImports/'+plan.batchId,{sourceSha256:plan.sourceSha256,businessDate:plan.businessDate,productCount:79,brandCount:plan.brands.length,createdBy:uid},['createdAt']);
 if(writes.length>500)throw Error('Import exceeds atomic batch limit.');
 await writeFile(path+'.applied-backup.json',JSON.stringify({project,plan,writes},null,2),{mode:0o600});
 await api(':commit','POST',{writes});
 function decode(value:any):any{if('nullValue' in value)return null;if('integerValue' in value)return Number(value.integerValue);if('stringValue' in value)return value.stringValue;if('booleanValue' in value)return value.booleanValue;if('arrayValue' in value)return (value.arrayValue.values??[]).map(decode);if('mapValue' in value)return Object.fromEntries(Object.entries(value.mapValue.fields??{}).map(([k,v])=>[k,decode(v)]));throw Error('Unexpected import verification value');}
 for(const p of plan.products){const saved=await api('/inventoryProducts/'+p.id),expected={...inventoryFields(p),source:p.source};for(const [key,value] of Object.entries(expected))assert.deepEqual(decode(saved.fields[key]),value,'Read-back verification failed: '+p.id+' '+key);const audit=await api('/inventoryMovements/'+p.id+'-0000000001');if(!audit||audit.fields.productId.stringValue!==p.id)throw Error('Opening audit verification failed.');}
 console.log('Verified create-only import: 79 products, all unverified; no retailer, receipt or cash changes.');
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
