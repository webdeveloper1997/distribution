// Installs candidate rules into the fixed local demo emulator only.
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {captureRules} from './backup-capture-rules.mjs';
import {compactRules} from './compact-firestore-rules.mjs';
export async function installCaptureRules(enabled=true){
 const original=await readFile(new URL('../firestore.rules',import.meta.url),'utf8');
 const source=compactRules(enabled?captureRules(original):original).source;
 const response=await fetch('http://127.0.0.1:18080/emulator/v1/projects/demo-recovery:securityRules',{
  method:'PUT',signal:AbortSignal.timeout(120000),headers:{'Content-Type':'application/json'},body:JSON.stringify({rules:{files:[{name:'firestore.rules',content:source}]}})
 });
 const result=await response.json();
 if(!response.ok||(result.issues??[]).some(issue=>issue.severity==='ERROR'))throw Error(JSON.stringify(result));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await installCaptureRules();
