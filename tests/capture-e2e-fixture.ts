// Synthetic records only; both SDK connections are explicitly local.
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase/app';
import {getAuth,connectAuthEmulator,signInWithEmailAndPassword,signOut} from 'firebase/auth';
import {getFirestore,connectFirestoreEmulator,terminate,serverTimestamp,updateDoc as rawUpdateDoc,deleteDoc as rawDeleteDoc,writeBatch as rawBatch} from 'firebase/firestore';
import {doc,setDoc,updateDoc,deleteDoc} from '../lib/firestore';
import {seedLocalAccounts,localProject} from '../scripts/seed-local-auth.mjs';
async function main(){
if(localProject!=='demo-recovery'||process.env.NEXT_PUBLIC_INCREMENTAL_CAPTURE!=='true')throw Error('Capture emulator configuration required');
const account=(await seedLocalAccounts()).find(row=>row.role==='admin')!;
const app=initializeApp({projectId:localProject,apiKey:'demo'}),auth=getAuth(app),db=getFirestore(app);
connectAuthEmulator(auth,'http://127.0.0.1:19099',{disableWarnings:true});
connectFirestoreEmulator(db,'127.0.0.1',18080);
try{
 await signInWithEmailAndPassword(auth,account.email,account.password);
 if(process.argv[2]==='before'){
  for(const id of ['capture-e2e-edit','capture-e2e-delete'])await setDoc(doc(db,'retailerTags',id),{name:'Before',createdBy:account.uid,createdAt:serverTimestamp()});
  const orphan=await fetch(`http://127.0.0.1:18080/v1/projects/${localProject}/databases/(default)/documents/testWorkspaces/capture-e2e-orphan/runs/r/retailerTags/orphan`,{
   method:'PATCH',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify({fields:{name:{stringValue:'Missing parent discovery'}}})
  });assert.equal(orphan.ok,true);
  const denied=(error:unknown)=>(error as {code?:string}).code==='permission-denied';
  await assert.rejects(rawUpdateDoc(doc(db,'retailerTags','capture-e2e-edit'),{name:'Untracked',updatedBy:account.uid,updatedAt:serverTimestamp()}),denied);
  await assert.rejects(rawDeleteDoc(doc(db,'backupActive',account.uid)),denied);
  const old=doc(db,'backupDirty',account.uid+'~20000101'),tag=doc(db,'retailerTags','capture-e2e-edit'),nonce='X'.repeat(20);
  const result=await fetch(`http://127.0.0.1:18080/v1/projects/${localProject}/databases/(default)/documents/${old.path}`,{
   method:'PATCH',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify({fields:{
    owner:{stringValue:account.uid},shard:{stringValue:'20000101'},nonce:{stringValue:nonce},
    committedAt:{timestampValue:'2000-01-01T00:00:00Z'},paths:{arrayValue:{values:[{referenceValue:`projects/${localProject}/databases/(default)/documents/${tag.path}`}]}}
   }})
  });assert.equal(result.ok,true);
  const replay=rawBatch(db);replay.update(tag,{name:'Replay',updatedBy:account.uid,updatedAt:serverTimestamp()});replay.set(doc(db,'backupActive',account.uid),{
   shard:'20000101',nonce,paths:[tag],marker:old,committedAt:serverTimestamp()
  });await assert.rejects(replay.commit(),denied);
  console.log('PASS: old shard replay is denied even when it contains the same business path.');
  console.log('PASS: untracked business writes and client deletion of capture metadata are denied.');
 }else if(process.argv[2]==='after'){
  await updateDoc(doc(db,'retailerTags','capture-e2e-edit'),{name:'After',updatedBy:account.uid,updatedAt:serverTimestamp()});
  await deleteDoc(doc(db,'retailerTags','capture-e2e-delete'));
  await setDoc(doc(db,'retailerTags','capture-e2e-create'),{name:'New',createdBy:account.uid,createdAt:serverTimestamp()});
 }else throw Error('Use before or after');
}finally{await signOut(auth);await terminate(db);await deleteApp(app);}

}
void main().catch(error=>{console.error(error);process.exitCode=1;});
