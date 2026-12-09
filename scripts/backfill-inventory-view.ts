// Populate the cost-free member view of existing inventory. Defaults to dry-run.
// Version preconditions prevent a stale view if an admin edits stock concurrently.
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {inventoryView,type InventoryView} from '../lib/inventory';
async function main(){
 const emulator=process.argv.includes('--emulator'),apply=process.argv.includes('--apply'),project=emulator?'demo-recovery':'credit-recovery-88d3b',base=`projects/${project}/databases/(default)/documents`,root=(emulator?'http://127.0.0.1:18080':'https://firestore.googleapis.com')+'/v1/'+base;
 let token='owner';
 if(!emulator){const require=createRequire(process.cwd()+'/package.json'),{getAccessToken}=require('firebase-tools/lib/auth'),config=JSON.parse(await readFile(process.env.RECOVERY_FIREBASE_CONFIG||'/tmp/recovery-firebase/configstore/firebase-tools.json','utf8'));token=(await getAccessToken(config.tokens.refresh_token,[])).access_token;}
 async function api(path:string,method='GET',body?:unknown){const r=await fetch(root+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});if(r.status===404)return null;const data=await r.json();if(!r.ok)throw Error('Firestore '+r.status+': '+data.error?.message);return data;}
 function decode(value:any):any{if('nullValue' in value)return null;if('integerValue' in value)return Number(value.integerValue);if('stringValue' in value)return value.stringValue;if('booleanValue' in value)return value.booleanValue;if('arrayValue' in value)return (value.arrayValue.values??[]).map(decode);if('mapValue' in value)return Object.fromEntries(Object.entries(value.mapValue.fields??{}).map(([k,v])=>[k,decode(v)]));throw Error('Unsupported public inventory field');}
 function encode(value:unknown):any{if(value===null)return {nullValue:null};if(typeof value==='boolean')return {booleanValue:value};if(typeof value==='string')return {stringValue:value};if(typeof value==='number'&&Number.isSafeInteger(value))return {integerValue:String(value)};throw Error('Unsupported public inventory field');}
 const source:{name:string;fields:Record<string,any>;updateTime:string}[]=[];let page='';
 do{const result=await api('/inventoryProducts?pageSize=1000'+(page?'&pageToken='+encodeURIComponent(page):''));source.push(...(result?.documents??[]));page=result?.nextPageToken??'';}while(page);
 let changed=0;
 for(let offset=0;offset<source.length;offset+=200){
  const names=source.slice(offset,offset+200).map(document=>document.name),viewNames=names.map(name=>base+'/inventoryViews/'+name.split('/').at(-1));
  const transaction=apply?(await api(':beginTransaction','POST',{})).transaction:undefined;
  try{
   // Reading both documents in the transaction makes concurrent admin changes
   // abort the commit without touching the private product or its timestamps.
   const snapshot=await api(':batchGet','POST',{documents:[...names,...viewNames],...(transaction?{transaction}:{})});
   const found=new Map<string,{name:string;fields:Record<string,any>;updateTime:string}>((snapshot??[]).filter((row:any)=>row.found).map((row:any)=>[row.found.name,row.found]));
   const writes:unknown[]=[],expected:{path:string;view:Omit<InventoryView,'id'>}[]=[];
   for(const name of names){
    const document=found.get(name);if(!document)throw Error('Product changed during backfill; rerun the script.');
    const id=name.split('/').at(-1)!,fields=document.fields;
    // Decode only allowlisted fields; never copy source, costs, values or notes.
    const keys=['name','brandId','categoryId','kind','volumeMl','piecesPerCarton','quantityPieces','inventoryVerified','version'];
    const sourceView={id,...Object.fromEntries(keys.map(k=>[k,decode(fields[k])]))} as InventoryView;
    const {id:_id,...view}=inventoryView(sourceView),path='/inventoryViews/'+id,current=found.get(base+path);
    const currentView=current?Object.fromEntries(Object.entries(current.fields??{}).map(([k,v])=>[k,decode(v)])):null;
    try{assert.deepEqual(currentView,view);continue;}catch{}
    writes.push({update:{name:base+path,fields:Object.fromEntries(Object.entries(view).map(([k,v])=>[k,encode(v)]))},currentDocument:current?{updateTime:current.updateTime}:{exists:false}});
    expected.push({path,view});changed++;
   }
   if(apply&&writes.length){await api(':commit','POST',{writes,transaction});for(const {path,view} of expected){const saved=await api(path),actual=Object.fromEntries(Object.entries(saved.fields).map(([k,v])=>[k,decode(v)]));assert.deepEqual(actual,view,'View read-back mismatch');}}
   else if(transaction)await api(':rollback','POST',{transaction});
  }catch(error){if(transaction)await api(':rollback','POST',{transaction}).catch(()=>{});throw error;}
 }

 console.log(JSON.stringify({applied:apply,products:source.length,viewsChanged:changed,privateInventoryChanged:false}));
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
