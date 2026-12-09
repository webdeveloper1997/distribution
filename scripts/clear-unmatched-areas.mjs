import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {isDeepStrictEqual} from 'node:util';

const root='https://firestore.googleapis.com/v1/projects/credit-recovery-88d3b/databases/(default)/documents';
const previous=JSON.parse(await readFile('data/area-cleanup-2026-11-25T11-26-30-722Z/plan.json','utf8'));
const targets=previous.unresolved.filter(r=>r.area!=='');
if(targets.length!==19||new Set(targets.map(r=>r.id)).size!==19)throw Error('Unexpected target list');
async function api(path,body){
 const r=await fetch(root+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
 const data=await r.json();if(!r.ok)throw Error(`${r.status}: ${JSON.stringify(data)}`);return data;
}
async function list(){let docs=[],page='';do{const result=await api('/retailers?pageSize=300'+(page?'&pageToken='+encodeURIComponent(page):''));docs.push(...(result.documents||[]));page=result.nextPageToken||'';}while(page);return docs;}
const before=await list();const byId=new Map(before.map(d=>[d.name.split('/').at(-1),d]));
const changes=targets.map(t=>{const d=byId.get(t.id);if(!d||d.fields.area?.stringValue!==t.area)throw Error('Area changed since review: '+t.id);return d;});
const directory='data/area-clear-'+new Date().toISOString().replace(/[:.]/g,'-');await mkdir(directory,{recursive:true});
await writeFile(directory+'/before.json',JSON.stringify(before,null,2));
await writeFile(directory+'/plan.json',JSON.stringify(targets,null,2));
const commit=await api(':commit',{writes:changes.map(d=>({update:{name:d.name,fields:{area:{stringValue:''}}},updateMask:{fieldPaths:['area']},currentDocument:{updateTime:d.updateTime}}))});
await writeFile(directory+'/commit.json',JSON.stringify(commit,null,2));
const after=await list();await writeFile(directory+'/after.json',JSON.stringify(after,null,2));
const afterById=new Map(after.map(d=>[d.name.split('/').at(-1),d]));const targetIds=new Set(targets.map(t=>t.id));
if(before.length!==after.length)throw Error('Retailer count changed');
for(const old of before){const id=old.name.split('/').at(-1);const expected=structuredClone(old.fields);if(targetIds.has(id))expected.area={stringValue:''};if(!isDeepStrictEqual(expected,afterById.get(id)?.fields))throw Error('Unexpected field change: '+id);}
const localPath='data/retailers.json';const originalLocal=await readFile(localPath,'utf8');await writeFile(directory+'/local-before.json',originalLocal);const local=JSON.parse(originalLocal);let localUpdates=0;
for(const r of local)if(targetIds.has(r.id)){r.area='';localUpdates++;}
await writeFile(localPath,JSON.stringify(local,null,2)+'\n');
console.log(JSON.stringify({cleared:changes.length,retailers:after.length,blankAreas:after.filter(d=>!d.fields.area?.stringValue).length,nonblankAreas:[...new Set(after.map(d=>d.fields.area?.stringValue).filter(Boolean))].sort(),localUpdates,backup:directory,verified:true},null,2));
