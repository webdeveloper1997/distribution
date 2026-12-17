'use client';
import {useEffect,useState} from 'react';
import {collection,onSnapshot,query,where} from '@/lib/firestore';
import {db} from '@/lib/firebase';
import {decideContact,pendingPatch} from '@/lib/contact-review';
import {retailerContacts} from '@/lib/retailer-contacts';
import type {Retailer} from '@/lib/ledger';
import type {Vendor} from '@/lib/vendor-writes';
import {useAccount} from './auth-gate';

function fields(p:Retailer|Vendor){
 return {Name:p.name,Contacts:retailerContacts(p).map(c=>[c.name,c.phone].filter(Boolean).join(' · ')).join('\n'),...('location' in p?{Area:p.area,Location:p.location,Notes:p.notes??''}:{})} as Record<string,string>;
}
function Request({party:p}:{party:Retailer|Vendor}){
 const {profile}=useAccount(),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const r=p.contactReview!,fresh=r.kind==='new',kind='balancePaisa' in p?'Vendor':p.accountType?'Customer':'Retailer';
 const before=fields(p),inactive='balancePaisa' in p?p.deleted:p.deletedAt||p.mergedInto;
 let after=before,invalid=false;
 try{after=fields({...p,...pendingPatch(p)});}catch{invalid=true;}
 async function decide(approve:boolean){
  setBusy(true);setError('');
  try{await decideContact(db,profile.uid,p,approve);}catch(e){setError(e instanceof Error?e.message:'Please retry.');}finally{setBusy(false);}
 }
 return <article><small>{fresh?'New retailer':kind+' update'} · {r.author}</small><h3>{p.name}</h3>
 {Object.keys(after).filter(k=>fresh?after[k]:after[k]!==before[k]).map(k=><div key={k}><small>{k}</small>{!fresh&&<del>{before[k]||'Empty'}</del>}<strong>{after[k]||'Remove'}</strong></div>)}
 {invalid&&<p className="alert">Invalid or outdated request. Dismiss and resubmit.</p>}
 {error&&<p className="alert">{error}</p>}
 <footer><button className="primary" disabled={busy||invalid||!!inactive} onClick={()=>void decide(true)}>Approve</button>{(!fresh||!!inactive)&&<button className="secondary" disabled={busy} onClick={()=>void decide(false)}>Dismiss</button>}</footer></article>;
}
export default function ContactApprovals({directory}:{directory:Retailer[]}){
 const {profile}=useAccount(),[vendors,set]=useState<Vendor[]>(),[failed,fail]=useState(false);
 useEffect(()=>{
  if(profile.role!=='admin')return;
  return onSnapshot(query(collection(db,'vendors'),where('contactReview.kind','==','edit')),s=>set(s.docs.map(d=>({...d.data(),id:d.id} as Vendor))),()=>fail(true));
 },[profile.role]);
 if(profile.role!=='admin')return null;
 const rows=[...directory,...vendors??[]].filter(p=>p.contactReview);
 return <section className="contact-queue">{failed?<p className="alert">Unable to load vendor requests.</p>:!vendors?<p>Loading requests…</p>:!rows.length?<p>No contact changes awaiting approval.</p>:null}
 {rows.map(p=><Request key={('balancePaisa' in p?'v':'r')+p.id} party={p}/>)}</section>;
}
