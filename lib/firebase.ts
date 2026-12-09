import {getApps,initializeApp} from 'firebase/app';
import {getAuth,connectAuthEmulator} from 'firebase/auth';
import {initializeFirestore,persistentLocalCache,persistentMultipleTabManager,getFirestore,connectFirestoreEmulator} from 'firebase/firestore';
import config from './firebase-config.json';
import {accountAppName,selectedAccountKey} from './account-access';

// Local development defaults to a demo project; production remains opt-in.
export const useFirebaseEmulators=process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS===undefined?process.env.NODE_ENV==='development':process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS==='true';
export const firebaseProjectId=useFirebaseEmulators?'demo-recovery':config.projectId;
const settings=useFirebaseEmulators?{...config,projectId:firebaseProjectId,apiKey:'demo-recovery-api-key',authDomain:'demo-recovery.firebaseapp.com'}:config;
const selectionKey=selectedAccountKey(firebaseProjectId);
function savedAppName(){
 if(typeof window==='undefined')return null;
 try{const name=localStorage.getItem(selectionKey);return name?.startsWith(`recovery-${firebaseProjectId}-account-`)?name:null;}catch{return null;}
}
function initialize(name:string){
 const existing=getApps().find(app=>app.name===name);const app=existing||initializeApp(settings,name);
 const auth=getAuth(app);
 const db=existing?getFirestore(app):initializeFirestore(app,{localCache:persistentLocalCache({tabManager:persistentMultipleTabManager()})});
 if(useFirebaseEmulators&&!existing){
  connectAuthEmulator(auth,`http://${process.env.NEXT_PUBLIC_AUTH_EMULATOR_HOST||'127.0.0.1:19099'}`,{disableWarnings:true});
  const [host,port]=(process.env.NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST||'127.0.0.1:18080').split(':');connectFirestoreEmulator(db,host,Number(port));
 }
 return {app,auth,db};
}
const active=initialize(savedAppName()||`recovery-${firebaseProjectId}-signed-out`);
export const {app,auth,db}=active;
// App names isolate SDK document caches and pending queues between accounts.
export function firebaseForAccount(email:string){return initialize(accountAppName(firebaseProjectId,email));}
export function rememberAccount(name:string|null){if(name)localStorage.setItem(selectionKey,name);else localStorage.removeItem(selectionKey);}
export function requireUserId(){const user=auth.currentUser;if(!user)throw Error('Sign in before saving changes.');return user.uid;}
