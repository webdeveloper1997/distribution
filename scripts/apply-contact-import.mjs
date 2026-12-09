import {readFile,writeFile} from 'node:fs/promises';
const root='https://firestore.googleapis.com/v1/projects/credit-recovery-88d3b/databases/(default)/documents';
const plan=JSON.parse(await readFile('data/contact-import-plan.json','utf8'));
const before=JSON.parse(await readFile('data/retailers-before-phones.json','utf8')).documents;
if(plan.length!==141||new Set(plan.map(p=>p.retailerId)).size!==plan.length)throw Error('Unexpected import plan');
for(const p of plan){const d=before.find(d=>d.name.endsWith('/'+p.retailerId));if(!d||d.fields.name.stringValue!==p.retailerName||d.fields.phone.stringValue||!/^03\d{9}$/.test(p.phone))throw Error('Unsafe import row '+p.retailerId);}
// Atomic phone-only update with snapshot version preconditions. Concurrent edits abort the batch.
const writes=plan.map(p=>({update:{name:`projects/credit-recovery-88d3b/databases/(default)/documents/retailers/${p.retailerId}`,fields:{phone:{stringValue:p.phone}}},updateMask:{fieldPaths:['phone']},currentDocument:{updateTime:p.updateTime}}));
const result=await fetch(root+':commit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({writes})});
const response=await result.json();if(!result.ok)throw Error(JSON.stringify(response));
await writeFile('data/contact-import-result.json',JSON.stringify(response,null,2));
const r=await fetch(root+'/retailers?pageSize=300');if(!r.ok)throw Error('Verification fetch failed');const after=await r.json();
await writeFile('data/retailers-after-phones.json',JSON.stringify(after,null,2));
if(after.documents.length!==before.length)throw Error('Retailer count changed');
for(const old of before){const now=after.documents.find(d=>d.name===old.name);if(!now)throw Error('Missing retailer');const intended=plan.find(p=>now.name.endsWith('/'+p.retailerId));const expected=structuredClone(old.fields);if(intended)expected.phone={stringValue:intended.phone};if(JSON.stringify(Object.entries(expected).sort())!==JSON.stringify(Object.entries(now.fields).sort()))throw Error('Unexpected data change '+old.name);}
const local=JSON.parse(await readFile('data/retailers.json','utf8'));for(const p of plan)local.find(r=>r.id===p.retailerId).phone=p.phone;
await writeFile('data/retailers.json',JSON.stringify(local,null,2));
console.log('Verified:',plan.length,'phone numbers updated; all other retailer fields unchanged; accounts:',after.documents.length);
