import {browserLocalPersistence,setPersistence,signInWithEmailAndPassword,signOut} from 'firebase/auth';
import {doc,getDocFromServer,getDocsFromCache,collection,waitForPendingWrites} from 'firebase/firestore';
import {auth,db,firebaseForAccount,rememberAccount} from './firebase';
import {accountProfile,normalizeEmail} from './account-access';

export async function signInAccount(email:string,password:string){
 const account=firebaseForAccount(normalizeEmail(email));
 await setPersistence(account.auth,browserLocalPersistence);
 const credential=await signInWithEmailAndPassword(account.auth,normalizeEmail(email),password);
 try{
  const profile=await getDocFromServer(doc(account.db,'users',credential.user.uid));
  const approved=accountProfile(credential.user.uid,profile.data());
  if(!approved)throw Object.assign(Error('Not approved'),{code:'auth/account-not-approved'});
  // A renamed login keeps its original SDK cache and queued offline writes.
  const retained=approved.cacheEmail?firebaseForAccount(approved.cacheEmail):account;
  if(retained.app.name!==account.app.name){
   await setPersistence(retained.auth,browserLocalPersistence);
   const signed=await signInWithEmailAndPassword(retained.auth,normalizeEmail(email),password);
   if(signed.user.uid!==credential.user.uid){await signOut(retained.auth);throw Object.assign(Error('Account identity changed'),{code:'auth/account-not-approved'});}
   await signOut(account.auth);
  }
  rememberAccount(retained.app.name);
 }catch(error){await signOut(account.auth);throw error;}
}
export async function signOutAccount(){
 if(!navigator.onLine){
  for(const name of ['entries','retailers','dailySalesReports']){
   const snapshot=await getDocsFromCache(collection(db,name));
   if(snapshot.metadata.hasPendingWrites||snapshot.docs.some(d=>d.metadata.hasPendingWrites))throw Error('Connect and sync your pending changes before signing out.');
  }
 }else{
  let timeout:ReturnType<typeof setTimeout>|undefined;
  try{await Promise.race([waitForPendingWrites(db),new Promise<never>((_,reject)=>{timeout=setTimeout(()=>reject(Error('Changes have not finished syncing. Keep working and try signing out after reconnecting.')),10000);})]);}finally{if(timeout)clearTimeout(timeout);}
 }
 await signOut(auth);rememberAccount(null);
}
