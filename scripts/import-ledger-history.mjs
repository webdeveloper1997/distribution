import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {api} from './setup-cloud.mjs';
const root='https://firestore.googleapis.com/v1/projects/credit-recovery-88d3b/databases/(default)/documents';
const sections=JSON.parse(await readFile('data/ledger-history-import.json','utf8'));
const sourceHash=createHash('sha256').update(await readFile('CUSTOMERS LEDGER (CHAUDHARY TRADERS).xlsx')).digest('hex');
function value(v){if(v===null)return {nullValue:null};if(typeof v==='string')return {stringValue:v};if(typeof v==='number'){if(!Number.isSafeInteger(v))throw Error('Noninteger amount');return {integerValue:String(v)};}if(Array.isArray(v))return {arrayValue:v.length?{values:v.map(value)}:{}};return {mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,value(x)]))}};}
async function list(name){let docs=[],page='';do{const d=await api(root+'/'+name+'?pageSize=300'+(page?'&pageToken='+encodeURIComponent(page):''));docs.push(...(d.documents||[]));page=d.nextPageToken;}while(page);return docs;}
const before={};for(const name of ['retailers','entries','visits'])before[name]=await list(name);
await writeFile('data/before-ledger-history-import.json',JSON.stringify(before,null,2));
const existing=await list('ledgerArchives');const existingById=new Map(existing.map(d=>[d.name.split('/').at(-1),d]));
const ids=sections.flatMap(s=>s.retailerIds);if(ids.length!==290||new Set(ids).size!==290||sections.length!==323)throw Error('Unexpected mapping counts');
for(const r of before.retailers){const s=sections.find(s=>s.retailerIds.includes(r.name.split('/').at(-1)));if(!s||s.reportedClosing!==r.fields.opening.arrayValue.values.reduce((n,v)=>n+Number(v.integerValue),0))throw Error('Ledger closing does not reconcile with opening '+r.name);}
const writes=[];
for(const {id,...section} of sections){const fields=value({...section,sourceHash,importVersion:1}).mapValue.fields;const old=existingById.get(id);if(old){if(old.fields.sourceHash?.stringValue!==sourceHash)throw Error('Existing archive has different source hash '+id);continue;}writes.push({update:{name:`projects/credit-recovery-88d3b/databases/(default)/documents/ledgerArchives/${id}`,fields},currentDocument:{exists:false}});}
if(writes.length){const result=await api(root+':commit','POST',{writes});await writeFile('data/ledger-history-import-result.json',JSON.stringify(result,null,2));}
const after=await list('ledgerArchives');
function canonical(v){if(Array.isArray(v))return v.map(canonical);if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));return v;}
for(const {id,...section} of sections){const actual=after.find(d=>d.name.endsWith('/'+id));const expected=value({...section,sourceHash,importVersion:1}).mapValue.fields;if(!actual||JSON.stringify(canonical(actual.fields))!==JSON.stringify(canonical(expected)))throw Error('Archive verification failed '+id);}
for(const name of ['retailers','entries','visits']){const now=await list(name);for(const old of before[name]){const same=now.find(d=>d.name===old.name);if(!same||JSON.stringify(canonical(old.fields))!==JSON.stringify(canonical(same.fields)))throw Error('Existing record changed during import '+old.name);}}
console.log(JSON.stringify({created:writes.length,verifiedArchives:sections.length,transactions:sections.reduce((n,s)=>n+s.transactions.length,0),matchedRetailers:ids.length,matchedTransactions:sections.filter(s=>s.retailerIds.length).reduce((n,s)=>n+s.transactions.length,0),unattachedArchives:sections.filter(s=>!s.retailerIds.length).length,currentRecordsUnchanged:true}));
