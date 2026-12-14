import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {readFile,writeFile} from 'node:fs/promises';
import {compactRules} from './compact-firestore-rules.mjs';
import {createRequire} from 'node:module';
import {seedLocalAccounts} from './seed-local-auth.mjs';
const require=createRequire(import.meta.url);
const mode=process.argv[2]||'dev';
const rules=compactRules(await readFile(new URL('../firestore.rules',import.meta.url),'utf8')).source;
await writeFile(new URL('../firestore.deploy.rules',import.meta.url),rules);
if(!['dev','preview','emulators','test','test-cash','test-inventory','test-trade','test-workspace','test-numbers','test-settlement','test-financing','test-staff-transfers'].includes(mode))throw Error('Use dev, preview, emulators, or test.');
const environment={...process.env,NEXT_PUBLIC_USE_FIREBASE_EMULATORS:'true',FIREBASE_EMULATORS_PATH:process.cwd()+'/.tools/firebase-emulators'};
const javaHome=process.env.RECOVERY_JAVA_HOME||(existsSync('/tmp/recovery-java/bin/java')?'/tmp/recovery-java':null);
if(javaHome)environment.PATH=javaHome+'/bin:'+environment.PATH;
const children=new Set();let stopping=false;
function run(path,args=[]){const child=spawn(process.execPath,[path,...args],{env:environment,stdio:'inherit'});children.add(child);child.on('exit',()=>children.delete(child));return child;}
function completion(child){return new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',code=>code===0?resolve():reject(Error('Local process exited with code '+code)));});}
function stop(){if(stopping)return;stopping=true;for(const child of children)child.kill('SIGINT');}
process.on('SIGINT',stop);process.on('SIGTERM',stop);
async function ready(){try{const responses=await Promise.all([fetch('http://127.0.0.1:19099/',{signal:AbortSignal.timeout(1000)}),fetch('http://127.0.0.1:18080/',{signal:AbortSignal.timeout(1000)})]);return responses.every(r=>r.status<500);}catch{return false;}}
try{
 if(!await ready()){
  const args=['emulators:start','--project','demo-recovery','--only','auth,firestore','--export-on-exit=.firebase-local-data'];
  if(existsSync('.firebase-local-data/firebase-export-metadata.json'))args.push('--import=.firebase-local-data');
  const emulator=run(require.resolve('firebase-tools/lib/bin/firebase.js'),args);let exited=false;emulator.once('exit',()=>{exited=true;});
  const deadline=Date.now()+600000;
  while(!await ready()){if(exited||Date.now()>deadline||stopping)throw Error('Local emulators did not start. Check the emulator output for port/download errors; Java 21+ is required.');await new Promise(resolve=>setTimeout(resolve,500));}
 }
 const updated=await fetch('http://127.0.0.1:18080/emulator/v1/projects/demo-recovery:securityRules',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({rules:{files:[{name:'firestore.rules',content:rules}]}})});
 const compiled=await updated.json();if(!updated.ok||(compiled.issues??[]).some(issue=>issue.severity==='ERROR'))throw Error('Local rules failed to load: '+JSON.stringify(compiled));
 await seedLocalAccounts();
 console.log('\nLocal accounts: admin@example.test / salesman@example.test / hassan@example.test / tariq@example.test\nPassword for all: LocalTest123!\nDemo data only; production is unchanged.\n');
 if(mode==='test-staff-transfers')await completion(run('--import',['tsx',new URL('../tests/staff-transfers-emulator.test.ts',import.meta.url).pathname]));
 else if(mode==='dev')await completion(run(require.resolve('next/dist/bin/next'),['dev','--hostname','127.0.0.1','--port',process.env.RECOVERY_LOCAL_PORT||'3000']));
 else if(mode==='preview'){await completion(run(require.resolve('next/dist/bin/next'),['build']));await completion(run(new URL('./service-worker.mjs',import.meta.url).pathname));await completion(run(new URL('./serve-local.mjs',import.meta.url).pathname));}
 else if(mode==='test-financing')await completion(run('--import',['tsx',new URL('../tests/financing-emulator.test.ts',import.meta.url).pathname]));
 else if(mode==='test-settlement')await completion(run('--import',['tsx',new URL('../tests/settlement-emulator.test.ts',import.meta.url).pathname]));
 else if(mode==='test-numbers')await completion(run('--import',['tsx',new URL('../tests/document-number-emulator.test.ts',import.meta.url).pathname]));
 else if(mode==='test-workspace')await completion(run('--import',['tsx',new URL('../tests/test-workspace-emulator.test.ts',import.meta.url).pathname]));
 else if(mode==='test-trade')await completion(run('--import',['tsx',new URL('../tests/trade-emulator.test.ts',import.meta.url).pathname]));
 else if(mode==='test-inventory')await completion(run('--import',['tsx',new URL('../tests/inventory-emulator.test.ts',import.meta.url).pathname]));
 else if(mode==='test-cash')await completion(run('--import',['tsx',new URL('../tests/cash-emulator.test.ts',import.meta.url).pathname]));
 else if(mode==='test'){await completion(run('--import',['tsx',new URL('../tests/staff-transfers-emulator.test.ts',import.meta.url).pathname]));await completion(run(new URL('../tests/auth-emulator.test.mjs',import.meta.url).pathname));await completion(run('--import',['tsx',new URL('../tests/merge-emulator.test.ts',import.meta.url).pathname]));await completion(run('--import',['tsx',new URL('../tests/cash-emulator.test.ts',import.meta.url).pathname]));await completion(run('--import',['tsx',new URL('../tests/inventory-emulator.test.ts',import.meta.url).pathname]));await completion(run('--import',['tsx',new URL('../tests/trade-emulator.test.ts',import.meta.url).pathname]));await completion(run('--import',['tsx',new URL('../tests/test-workspace-emulator.test.ts',import.meta.url).pathname]));await completion(run('--import',['tsx',new URL('../tests/document-number-emulator.test.ts',import.meta.url).pathname]));await completion(run('--import',['tsx',new URL('../tests/settlement-emulator.test.ts',import.meta.url).pathname]));await completion(run('--import',['tsx',new URL('../tests/financing-emulator.test.ts',import.meta.url).pathname]));}
 else if(children.size)await new Promise(resolve=>{process.once('SIGINT',resolve);process.once('SIGTERM',resolve);});
}finally{stop();}
