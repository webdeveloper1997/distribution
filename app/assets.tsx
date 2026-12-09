'use client';
import {useEffect,useRef,useState} from 'react';
import {collection,doc,onSnapshot,serverTimestamp,setDoc} from '@/lib/firestore';
import {db} from '@/lib/firebase';
import {money,parseAmount} from '@/lib/ledger';
import {useAccount} from './auth-gate';

export default function Assets(){
 const {profile}=useAccount();
 const [rows,setRows]=useState<{id:string;name:string;worthPaisa:number}[]|null>(null);
 const [name,setName]=useState(''),[worth,setWorth]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),lock=useRef(false);
 useEffect(()=>{
  if(profile.role!=='admin')return;
  return onSnapshot(collection(db,'assets'),s=>setRows(s.docs.map(row=>({id:row.id,name:row.data().name,worthPaisa:row.data().worthPaisa})).sort((a,b)=>a.name.localeCompare(b.name))),e=>setError(e.message));
 },[profile.role,profile.uid]);
 if(profile.role!=='admin')return null;
 return <section className="vendors-page"><div className="vendor-summary-hero"><span>Total asset worth</span><strong className="vendor-summary-value">{rows?'Rs '+money(rows.reduce((n,r)=>n+r.worthPaisa,0)):'Loading…'}</strong></div>
 <form className="customer-form" onSubmit={async e=>{
  e.preventDefault();if(lock.current)return;setError('');
  try{const value=parseAmount(worth);if(!name.trim())throw Error('Enter the asset name.');if(!navigator.onLine)throw Error('Connect to record an asset.');
   lock.current=true;setBusy(true);await setDoc(doc(collection(db,'assets')),{name:name.trim(),worthPaisa:value,createdBy:profile.uid,createdAt:serverTimestamp()});setName('');setWorth('');
  }catch(reason){setError((reason as Error).message);}finally{lock.current=false;setBusy(false);}
 }}><label>Asset name<input required maxLength={200} disabled={busy} value={name} onChange={e=>setName(e.target.value)}/></label><label>Asset worth (Rs)<input required inputMode="decimal" disabled={busy} value={worth} onChange={e=>setWorth(e.target.value)}/></label><button className="primary" disabled={busy}>{busy?'Saving…':'Add asset'}</button></form>
 {error&&<p role="alert">{error}</p>}{rows?.map(row=><div key={row.id} className="vendor-opening-strip"><strong>{row.name}</strong><span>Rs {money(row.worthPaisa)}</span></div>)}</section>;
}
