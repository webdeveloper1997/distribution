// Delete only the retired inventoryMovements.reason field; keep every audit row.
// Default is a read-only preflight. Deploy matching app/rules before --apply.
import {readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const emulator=process.argv.includes('--emulator'),apply=process.argv.includes('--apply'),project=emulator?'demo-recovery':'credit-recovery-88d3b';
let token='owner';if(!emulator){const require=createRequire(import.meta.url),config=JSON.parse(await readFile(process.env.RECOVERY_FIREBASE_CONFIG||(process.env.XDG_CONFIG_HOME||homedir()+'/.config')+'/configstore/firebase-tools.json','utf8'));token=(await require('firebase-tools/lib/auth').getAccessToken(config.tokens.refresh_token,[])).access_token;}
const base=(emulator?'http://127.0.0.1:18080':'https://firestore.googleapis.com')+`/v1/projects/${project}/databases/(default)/documents`,headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
async function api(path,body){const r=await fetch(base+path,{method:body?'POST':'GET',headers,...(body?{body:JSON.stringify(body)}:{})});if(!r.ok)throw Error('Inventory reason cleanup request failed: '+r.status);return r.json();}
async function records(){const found=[];let cursor;for(;;){const response=await api(':runQuery',{structuredQuery:{from:[{collectionId:'inventoryMovements',allDescendants:true}],orderBy:[{field:{fieldPath:'__name__'},direction:'ASCENDING'}],limit:200,...(cursor?{startAt:{values:[{referenceValue:cursor}],before:false}}:{})}}),rows=response.filter(r=>r.document).map(r=>r.document);for(const d of rows){const relative=d.name.split('/documents/')[1];if(!/^inventoryMovements\/[^/]+$|^testWorkspaces\/[^/]+\/runs\/[^/]+\/inventoryMovements\/[^/]+$/.test(relative))throw Error('Unexpected inventory audit location; no unrecognized records will be modified.');if(Object.hasOwn(d.fields??{},'reason'))found.push(d);}if(rows.length<200)return found;cursor=rows.at(-1).name;}}
const candidates=await records(),real=candidates.filter(d=>d.name.split('/documents/')[1].startsWith('inventoryMovements/')).length;
console.log(`${apply?'Apply':'Dry-run'}: ${real} business and ${candidates.length-real} test inventory history records contain the retired reason field.`);
if(!apply){console.log('No records changed. Review notes, stock, costs and audit history will be preserved.');process.exit(0);}
for(let start=0;start<candidates.length;start+=100){const page=candidates.slice(start,start+100);await api(':commit',{writes:page.map(d=>({update:{name:d.name,fields:{}},updateMask:{fieldPaths:['reason']},currentDocument:{updateTime:d.updateTime}}))});const checked=await api(':batchGet',{documents:page.map(d=>d.name)}),byName=new Map(checked.filter(r=>r.found).map(r=>[r.found.name,r.found]));for(const original of page){const after=byName.get(original.name),expected={...original.fields};delete expected.reason;assert.ok(after,'Inventory audit missing after cleanup.');assert.deepEqual(after.fields??{},expected,'Cleanup changed another inventory audit field.');}}
assert.equal((await records()).length,0,'Some inventory reason fields remain.');
console.log(`Deleted ${candidates.length} stored reason fields and verified all other audit fields are unchanged. Review notes and product records were not modified.`);
