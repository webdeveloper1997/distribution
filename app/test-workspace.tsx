'use client';

import {useEffect,useState,type ReactNode} from 'react';
import {doc,onSnapshot,waitForPendingWrites} from 'firebase/firestore';
import {FlaskConical,RotateCcw} from 'lucide-react';
import {db} from '@/lib/firebase';
import {scopeTestDatabase} from '@/lib/firestore';
import {openTestWorkspace,changeTestRole,clearOldTestRun,type TestWorkspace} from '@/lib/test-workspace';
import {testPrefix} from '@/lib/test-workspace-model';
import type {AccountRole} from '@/lib/account-access';
import {useAccount,TestSession} from './auth-gate';

export default function TestWorkspaceGate({children}:{children:ReactNode}){
 const {profile}=useAccount(),[mode,setMode]=useState<boolean|null>(null),[workspace,setWorkspace]=useState<TestWorkspace|null>(null),[role,setRole]=useState<AccountRole>('admin'),[error,setError]=useState(''),[busy,setBusy]=useState(false),[stale,setStale]=useState(false),[confirmReset,setConfirmReset]=useState(false);
 useEffect(()=>{setMode(new URLSearchParams(window.location.search).get('workspace')==='test');},[]);
 useEffect(()=>{
  if(!mode||profile.role!=='admin')return;
  let active=true,stop=()=>{},stopRole=()=>{};
  void openTestWorkspace(db,profile.uid).then(next=>{
   if(!active)return;
   const cleanupKey='test-workspace-cleanup:'+profile.uid;
   const old=sessionStorage.getItem(cleanupKey);
   if(old&&old!==next.run)void clearOldTestRun(db,{uid:profile.uid,run:old}).then(()=>{if(sessionStorage.getItem(cleanupKey)===old)sessionStorage.removeItem(cleanupKey);}).catch(()=>{});
   scopeTestDatabase(db,{uid:profile.uid,run:next.run});
   stopRole=onSnapshot(doc(db,testPrefix({uid:profile.uid,run:next.run})+'/users/'+profile.uid),snapshot=>{
    const value=snapshot.data()?.role;if(!active||snapshot.metadata.hasPendingWrites)return;
    if(value==='admin'||value==='accountant'||value==='salesman'||value==='zic-salesperson'){setRole(value);setWorkspace(next);}else if(!snapshot.metadata.fromCache){setStale(true);}
   },()=>{if(active)setStale(true);});
   stop=onSnapshot(doc(db,'testWorkspaces',profile.uid),snapshot=>{if(active&&!snapshot.metadata.fromCache&&snapshot.data()?.run!==next.run)setStale(true);},()=>{if(active)setStale(true);});
  }).catch(reason=>{if(active)setError(reason instanceof Error?reason.message:'Could not open test data.');});
  return()=>{active=false;stop();stopRole();};
 },[mode,profile.uid,profile.role]);
 async function switchRole(next:AccountRole){if(!workspace||busy)return;setBusy(true);setError('');try{await waitForPendingWrites(db);window.history.replaceState({...window.history.state,recoveryNavigation:undefined},'');await changeTestRole(db,{uid:profile.uid,run:workspace.run},next);setRole(next);}catch(reason){setError(reason instanceof Error?reason.message:'Could not switch test view.');}finally{setBusy(false);}}
 async function reset(){if(!workspace||busy)return;setBusy(true);setError('');try{const old=workspace.run;await openTestWorkspace(db,profile.uid,true);sessionStorage.setItem('test-workspace-cleanup:'+profile.uid,old);window.history.replaceState({...window.history.state,recoveryNavigation:undefined},'');window.location.reload();}catch(reason){setError(reason instanceof Error?reason.message:'Could not reset test data.');setBusy(false);}}
 async function leave(){setBusy(true);setError('');try{await waitForPendingWrites(db);window.location.assign('/');}catch{setError('Sync test changes before leaving.');setBusy(false);}}
 if(mode===false)return children;
 if(mode===null)return <main className="empty">Loading…</main>;
 if(profile.role!=='admin')return <main className="empty"><h1>Admin access required</h1><a href="/">Return to app</a></main>;
 return <><aside data-workspace-run={workspace?.run} className="test-workspace-bar" aria-label="Test workspace"><div><FlaskConical size={18}/><strong>Test workspace</strong><small>Separate test data</small></div><div><label>Test view<select aria-label="Test view" value={role} disabled={!workspace||busy||stale} onChange={e=>void switchRole(e.target.value as AccountRole)}><option value="admin">Admin</option><option value="accountant">Accountant</option><option value="salesman">Salesman</option><option value="zic-salesperson">ZIC salesperson</option></select></label><button className="secondary" disabled={!workspace||busy||stale} onClick={()=>setConfirmReset(true)}><RotateCcw size={15}/>Reset test data</button><button className="text-button" disabled={busy} onClick={()=>void leave()}>Back to business</button></div></aside>{error&&<p className="alert" role="alert">{error} <button onClick={()=>window.location.reload()}>Retry</button></p>}{stale?<main className="empty"><h2>Test workspace changed</h2><p>Reload to use the current test data.</p><button className="primary" onClick={()=>window.location.reload()}>Reload</button></main>:workspace&&!busy?<TestSession run={workspace.run} role={role}><div key={workspace.run+role}>{children}</div></TestSession>:!error&&<main className="empty">{busy?'Updating test workspace…':'Preparing test data…'}</main>}{confirmReset&&<div className="form-backdrop"><section className="form-sheet" role="dialog" aria-modal="true" aria-labelledby="reset-test-title"><h2 id="reset-test-title">Reset test data?</h2><p>All test entries will be cleared and the sample retailer, product, vendor, staff cash and wallet data restored. Your real business records stay unchanged.</p><button autoFocus className="secondary full" disabled={busy} onClick={()=>setConfirmReset(false)}>Keep testing</button><button className="danger full" disabled={busy} onClick={()=>{setConfirmReset(false);void reset();}}>Reset test data</button></section></div>}</>;
}
