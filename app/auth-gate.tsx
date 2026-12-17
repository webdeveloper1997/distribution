'use client';
import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {onAuthStateChanged} from 'firebase/auth';
import {doc,onSnapshot} from 'firebase/firestore';
import {LockKeyhole,LogIn,RefreshCw} from 'lucide-react';
import {app,auth,db,firebaseProjectId,useFirebaseEmulators} from '@/lib/firebase';
import {accountProfile,accountStorageScope,authErrorMessage,selectedAccountKey,type AccountProfile} from '@/lib/account-access';
import {readMemberCache,saveMemberCache} from '@/lib/ledger-cache';
import {TEST_ACCOUNT_VIEWS,testProfile} from '@/lib/test-workspace-model';
import {signInAccount,signOutAccount} from '@/lib/auth-actions';

type Session={testing?:boolean;profile:AccountProfile;scope:string;offline:boolean;signOut:()=>Promise<void>};
const SessionContext=createContext<Session|null>(null);
export function useAccount(){const session=useContext(SessionContext);if(!session)throw Error('An approved account is required.');return session;}
export function TestSession({run,role,children}:{run:string;role:AccountProfile['role'];children:ReactNode}){const session=useAccount();return <SessionContext.Provider value={{...session,testing:true,scope:session.scope+':testing:'+run,profile:{...session.profile,role,name:testProfile(session.profile.uid,role).name}}}>{children}</SessionContext.Provider>;}
export function AccountMenu(){const {profile,offline,testing}=useAccount();return <div className="account-menu"><span><strong>{testing?TEST_ACCOUNT_VIEWS[profile.role].name+' (Test)':profile.role==='admin'?'Muhammad':profile.name}</strong><small className={offline?'connection-status offline':'connection-status'} role="status" aria-live="polite">{offline?'Offline':'Online'}</small></span></div>;}
export default function AuthGate({children}:{children:ReactNode}){
 const [profile,setProfile]=useState<AccountProfile|null>(null),[ready,setReady]=useState(false),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[offline,setOffline]=useState(false);
 const leaving=useRef(false);
 const [reauthenticating,setReauthenticating]=useState(false);
 useEffect(()=>{
  if('serviceWorker' in navigator)void navigator.serviceWorker.register('/sw.js').catch(()=>{});
  let active=true,generation=0,unsubscribeMember=()=>{};
  const connection=()=>setOffline(!navigator.onLine);connection();window.addEventListener('online',connection);window.addEventListener('offline',connection);
  const accountChanged=(event:StorageEvent)=>{if(event.key===selectedAccountKey(firebaseProjectId)&&event.newValue!==app.name){setProfile(null);setReady(false);window.location.reload();}};
  window.addEventListener('storage',accountChanged);
  const unsubscribe=onAuthStateChanged(auth,user=>{
   const token=++generation;unsubscribeMember();unsubscribeMember=()=>{};setProfile(null);setMessage('');setReady(!user);
   if(!user)return;
   const scope=accountStorageScope(firebaseProjectId,user.uid);
   void (async()=>{
    const saved=await readMemberCache(scope).catch(()=>undefined);if(!active||token!==generation)return;
    const cached=saved?.uid===user.uid?accountProfile(user.uid,saved):null;
    if(cached){setProfile(cached);setReady(true);}
    unsubscribeMember=onSnapshot(doc(db,'users',user.uid),snapshot=>{
     if(!active||token!==generation)return;
     if(snapshot.metadata.hasPendingWrites)return;
     const member=accountProfile(user.uid,snapshot.data());
     if(member){setProfile(member);setReady(true);if(!snapshot.metadata.fromCache)void saveMemberCache(scope,member).catch(()=>{});}
     else if(!snapshot.metadata.fromCache){setProfile(null);setReady(true);setMessage('This account is not active or approved. Contact the account owner.');void saveMemberCache(scope,null).catch(()=>{});}
     else if(!cached){setReady(true);setMessage('Connect to the internet once to verify this account on this device.');}
    },error=>{if(!active||token!==generation)return;setProfile(null);setReady(true);setMessage(error.code==='permission-denied'?'Access could not be verified. Contact the account owner.':'Could not verify your access. Reconnect and reload the app.');void saveMemberCache(scope,null).catch(()=>{});});
   })();
  },()=>{if(active){setReady(true);setMessage('Could not restore your sign-in. Please reload the app.');}});
  return()=>{active=false;++generation;unsubscribe();unsubscribeMember();window.removeEventListener('online',connection);window.removeEventListener('offline',connection);window.removeEventListener('storage',accountChanged);};
 },[]);
 async function logout(){
  if(leaving.current)return;leaving.current=true;setBusy(true);setMessage('');
  try{await signOutAccount();window.history.replaceState({...window.history.state,recoveryNavigation:undefined},'');window.location.reload();}
  catch(error){setMessage(error instanceof Error?error.message:'Could not sign out. Retry after syncing.');setBusy(false);leaving.current=false;}
 }
 if(!ready||busy)return <main className="auth-shell"><div className="auth-card"><RefreshCw className="spin"/><h1>{busy?'Signing out…':'Loading…'}</h1></div></main>;
 if(!profile){
  if(reauthenticating)return <SignIn message={message} offline={offline}/>;
  if(auth.currentUser)return <main className="auth-shell"><section className="auth-card"><LockKeyhole/><h1>Account access</h1><p role="alert">{message||'Your account could not be verified.'}</p><button className="primary full" onClick={()=>setReauthenticating(true)}>Sign in again</button><button className="secondary full" onClick={()=>window.location.reload()}>Retry access check</button><button className="text-button" onClick={()=>void logout()}>Sign out</button></section></main>;
  return <SignIn message={message} offline={offline}/>;
 }
 return <SessionContext.Provider value={{profile,scope:accountStorageScope(firebaseProjectId,profile.uid),signOut:logout,offline}}><div key={profile.uid}>{message&&<div className="session-banner" role="alert">{message}</div>}{children}</div></SessionContext.Provider>;
}
function SignIn({message,offline}:{message:string;offline:boolean}){
 const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[passwordVisible,setPasswordVisible]=useState(false);
 async function submit(event:React.FormEvent){event.preventDefault();if(busy)return;if(!navigator.onLine){setError('Connect to the internet to sign in.');return;}setBusy(true);setError('');try{await signInAccount(email,password);setPassword('');window.history.replaceState({...window.history.state,recoveryNavigation:undefined},'');window.location.reload();}catch(error){setError(authErrorMessage(error));setBusy(false);}}
 return <main className="auth-shell"><section className="auth-card" aria-label="Sign in"><span className="brandmark">CT</span><h1>Chaudhary Traders</h1><form onSubmit={submit}>{(error||message)&&<p className="alert" role="alert">{error||message}</p>}{offline&&<p className="auth-note">An internet connection is needed for a new sign-in.</p>}<label>Email address<input type="email" name="email" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" required maxLength={254} value={email} onChange={event=>setEmail(event.target.value)} disabled={busy}/></label><label>Password<div className="auth-password"><input type={passwordVisible?'text':'password'} name="password" autoComplete="current-password" enterKeyHint="done" required value={password} onChange={event=>setPassword(event.target.value)} disabled={busy}/><button type="button" aria-label={passwordVisible?'Hide password':'Show password'} aria-pressed={passwordVisible} disabled={busy} onClick={()=>setPasswordVisible(v=>!v)}>{passwordVisible?'Hide':'Show'}</button></div></label><button className="primary full" disabled={busy}><LogIn size={18}/>{busy?'Signing in…':'Sign in'}</button></form>{useFirebaseEmulators&&<details className="auth-test-accounts"><summary>Local test accounts</summary><p>Admin: admin@example.test<br/>Tajammul: salesman@example.test<br/>Hassan: hassan@example.test<br/>Tariq: tariq@example.test<br/>Password for all: LocalTest123!</p></details>}</section></main>;
}
