// Add only the indexes needed for account-scoped cash history; never delete others.
import {readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{getAccessToken}=require('firebase-tools/lib/auth');
const config=JSON.parse(await readFile((process.env.XDG_CONFIG_HOME||homedir()+'/.config')+'/configstore/firebase-tools.json','utf8'));
const token=await getAccessToken(config.tokens.refresh_token,[]),project='credit-recovery-88d3b';
const root=`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/collectionGroups/cashMovements/indexes`;
async function api(url,method='GET',body){const response=await fetch(url,{method,headers:{Authorization:`Bearer ${token.access_token}`,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});const result=await response.json();if(!response.ok)throw Error('Index API '+response.status+': '+(result.error?.message??'request failed'));return result;}
const desired=JSON.parse(await readFile(new URL('../cash-history.indexes.json',import.meta.url),'utf8')).indexes;
const match=(index,wanted)=>index.queryScope===wanted.queryScope&&index.fields.length===wanted.fields.length&&index.fields.every((field,i)=>field.fieldPath===wanted.fields[i].fieldPath&&field.order===wanted.fields[i].order);
let existing=(await api(root)).indexes??[];
for(const wanted of desired){const field=wanted.fields[0].fieldPath,index=existing.find(row=>match(row,wanted));if(index){console.log(field+': '+index.state);continue;}if(!process.argv.includes('--apply')){console.log(field+': missing (run with --apply)');continue;}await api(root,'POST',{queryScope:wanted.queryScope,fields:wanted.fields});console.log(field+': creation requested');}
if(process.argv.includes('--apply')){const deadline=Date.now()+10*60*1000;let remaining='';while(true){existing=(await api(root)).indexes??[];const pending=desired.filter(wanted=>!existing.some(index=>match(index,wanted)&&index.state==='READY'));if(!pending.length){console.log('All account-history indexes are READY.');break;}if(existing.some(index=>desired.some(wanted=>match(index,wanted))&&index.state==='NEEDS_REPAIR'))throw Error('An account-history index needs repair');if(Date.now()>deadline)throw Error('Indexes are still building; run again before releasing the app');const names=pending.map(wanted=>wanted.fields[0].fieldPath).join(', ');if(names!==remaining){console.log('Waiting for: '+names);remaining=names;}await new Promise(resolve=>setTimeout(resolve,5000));}}
