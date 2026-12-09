import {readFile} from 'node:fs/promises';
const config=JSON.parse(await readFile('/tmp/recovery-firebase/configstore/firebase-tools.json','utf8'));
const token=config.tokens.access_token;
export async function api(url,method='GET',body){const r=await fetch(url,{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(`${r.status}: ${JSON.stringify(d)}`);return d;}
if(process.argv[2]==='enable') {for(const service of ['firestore.googleapis.com']){const d=await api(`https://serviceusage.googleapis.com/v1/projects/credit-recovery-88d3b/services/${service}:enable`,'POST',{});console.log(service,d.done?'enabled':'enabling');}}
if(process.argv[2]==='database'){console.log(await api('https://firestore.googleapis.com/v1/projects/credit-recovery-88d3b/databases?databaseId=(default)','POST',{locationId:'asia-south1',type:'FIRESTORE_NATIVE'}));}
if(process.argv[2]==='seed'){
 const retailers=JSON.parse(await readFile('data/retailers.json','utf8'));
 function value(v){if(typeof v==='string')return {stringValue:v};if(typeof v==='number')return {integerValue:String(v)};if(Array.isArray(v))return {arrayValue:{values:v.map(value)}};}
 let count=0;for(let i=0;i<retailers.length;i+=100){const writes=retailers.slice(i,i+100).map(({id,...r})=>({update:{name:`projects/credit-recovery-88d3b/databases/(default)/documents/retailers/${id}`,fields:Object.fromEntries(Object.entries(r).map(([k,v])=>[k,value(v)]))},currentDocument:{exists:false}}));await api('https://firestore.googleapis.com/v1/projects/credit-recovery-88d3b/databases/(default)/documents:commit','POST',{writes});count+=writes.length;}console.log('Imported',count,'retailers');
}
