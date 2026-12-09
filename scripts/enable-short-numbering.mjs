// Run after matching app/rules deployment. Idempotent; never resets the cutover.
import {readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {createRequire} from 'node:module';
const emulator=process.argv.includes('--emulator'),apply=process.argv.includes('--apply'),project=emulator?'demo-recovery':'credit-recovery-88d3b';
let token='owner';
if(!emulator){const require=createRequire(import.meta.url),{getAccessToken}=require('firebase-tools/lib/auth');const path=process.env.RECOVERY_FIREBASE_CONFIG||(process.env.XDG_CONFIG_HOME||homedir()+'/.config')+'/configstore/firebase-tools.json';const config=JSON.parse(await readFile(path,'utf8'));token=(await getAccessToken(config.tokens.refresh_token,[])).access_token;}
const root=(emulator?'http://127.0.0.1:18080':'https://firestore.googleapis.com')+`/v1/projects/${project}/databases/(default)/documents`,path='/settings/shortNumberPolicy';
const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
const current=await fetch(root+path,{headers});
if(current.ok){const document=await current.json();console.log('Short invoice/recovery numbering already enabled at '+document.fields.cutover.stringValue);}
else if(current.status!==404)throw Error('Could not check billing policy: '+current.status);
else if(!apply)console.log('Dry-run: the short-number cutover will be enabled; no records changed.');
else{const cutover=new Date().toISOString(),r=await fetch(root+':commit',{method:'POST',headers,body:JSON.stringify({writes:[{update:{name:`projects/${project}/databases/(default)/documents`+path,fields:{cutover:{stringValue:cutover}}},currentDocument:{exists:false}}]})});if(!r.ok)throw Error('Short-number cutover failed: '+r.status);console.log('Short invoice/recovery numbering enabled at '+cutover);}
