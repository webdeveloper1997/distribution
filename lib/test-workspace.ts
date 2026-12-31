import {runTransaction,writeBatch} from './backup-capture';
// Raw references here are intentionally limited to the admin's isolated tree.
import {doc,collection,getDocFromServer,getDocsFromServer,query,limit,waitForPendingWrites,type Firestore} from 'firebase/firestore';
import {TEST_COLLECTIONS,testFixtures,testPrefix,testProfile,type TestLocation} from './test-workspace-model';
import type {AccountRole} from './account-access';
export type TestWorkspace={run:string;ready:boolean};
function control(database:Firestore,uid:string){testPrefix({uid,run:'validate'});return doc(database,'testWorkspaces',uid);}
export async function openTestWorkspace(database:Firestore,uid:string,reset=false):Promise<TestWorkspace>{
 if(typeof navigator!=='undefined'&&navigator.onLine===false)throw Error('Connect to open or reset the test workspace.');
 // A reset waits for this device's queue; old generations are fenced in rules.
 await waitForPendingWrites(database);
 const ref=control(database,uid),newRun=crypto.randomUUID();
 const workspace=await runTransaction(database,async tx=>{
  const [profile,snapshot]=await Promise.all([tx.get(doc(database,'users',uid)),tx.get(ref)]);
  if(profile.data()?.active!==true||profile.data()?.role!=='admin')throw Error('Only admins can open the test workspace.');
  const saved=snapshot.data() as TestWorkspace|undefined;
  if(saved&&!reset)return saved;
  const next={run:newRun,ready:false};tx.set(ref,next);return next;
 });
 if(!workspace.ready){
  const batch=writeBatch(database),prefix=testPrefix({uid,run:workspace.run});
  for(const [path,data] of testFixtures(uid))batch.set(doc(database,prefix+'/'+path),data);
  batch.update(ref,{ready:true});await batch.commit();
 }
 return {run:workspace.run,ready:true};
}
export async function changeTestRole(database:Firestore,location:TestLocation,role:AccountRole){
 const ref=doc(database,testPrefix(location)+'/users/'+location.uid);
 await runTransaction(database,async tx=>{const current=await tx.get(ref);if(!current.exists())throw Error('Test account unavailable.');const data={role,name:testProfile(location.uid,role).name};tx.update(ref,data);tx.update(doc(database,testPrefix(location)+'/staffDirectory/'+location.uid),data);});
}
export async function clearOldTestRun(database:Firestore,location:TestLocation){
 const prefix=testPrefix(location),active=await getDocFromServer(control(database,location.uid));
 if(active.data()?.run===location.run)throw Error('Cannot clear the active test run.');
 for(const table of TEST_COLLECTIONS){
  let page;
  do{page=await getDocsFromServer(query(collection(database,prefix+'/'+table),limit(200)));if(page.empty)break;const batch=writeBatch(database);for(const row of page.docs)batch.delete(row.ref);await batch.commit();}while(page.size===200);
 }
}
