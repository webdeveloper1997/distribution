'use client';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Check,Clock3,LoaderCircle,MapPin,X} from 'lucide-react';
import {db} from '@/lib/firebase';
import {doc,runTransaction} from '@/lib/firestore';
import {contactRequest,pendingCoordinates,type ContactReview} from '@/lib/contact-review';
import {hasRetailerCoordinates} from '@/lib/retailer-filters';
import type {Retailer} from '@/lib/ledger';
import {useAccount} from './auth-gate';
import LocationField from './location-field';

export default function RetailerCoordinatesDialog({retailer,onClose,onSaved}:{retailer:Retailer;onClose:()=>void;onSaved:(message:string)=>void}){
 const {profile}=useAccount();
 const dialog=useRef<HTMLDialogElement>(null),saving=useRef(false);
 const [value,setValue]=useState('');
 const [busy,setBusy]=useState(false),[waiting,setWaiting]=useState(false),[error,setError]=useState('');
 const [concurrentReview,setConcurrentReview]=useState<ContactReview|null>(null);
 const verified=hasRetailerCoordinates(retailer.location);
 const pending=pendingCoordinates(retailer)??(verified?null:concurrentReview);
 const admin=profile.role==='admin';
 useEffect(()=>{
  const el=dialog.current!;
  el.showModal();
  return ()=>el.close();
 },[]);
 function close(){
  dialog.current?.close();
  onClose();
 }
 async function save(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(saving.current||waiting||pending||verified)return;
  const location=value.trim();
  if(!hasRetailerCoordinates(location)){
   setError('Enter a valid latitude and longitude, separated by a comma.');
   return;
  }
  if(!navigator.onLine){setError('Connect to the internet to save coordinates.');return;}
  saving.current=true;
  setBusy(true);
  setError('');
  try{
   const existing=await runTransaction(db,async tx=>{
    const ref=doc(db,'retailers',retailer.id);
    const current=(await tx.get(ref)).data() as Retailer|undefined;
    if(!current||current.deletedAt||current.mergedInto||current.accountType==='customer')throw Error('This retailer is no longer active.');
    const review=pendingCoordinates(current);
    if(review)return review;
    if(current.contactReview)throw Error('This retailer already has a change awaiting approval.');
    if(hasRetailerCoordinates(current.location))throw Error('Coordinates were already added. Use Edit contact to change them.');
    const patch={location};
    tx.update(ref,admin?patch:{contactReview:contactRequest(profile,current,patch)});
   });
   if(existing){setConcurrentReview(existing);return;}
   onSaved(admin?'Coordinates saved':'Coordinates submitted for approval');
   close();
  }catch(e){
   setError(e instanceof Error?e.message:'Could not save coordinates. Try again.');
  }finally{
   saving.current=false;
   setBusy(false);
  }
 }
 return <dialog ref={dialog} className="coordinates-dialog" aria-labelledby="coordinates-title" aria-describedby="coordinates-retailer"
  onCancel={e=>{e.preventDefault();if(!saving.current)close();}}>
  <form onSubmit={save}>
   <header>
    <span className={'coordinates-pin'+(pending?' coordinates-pin-pending':'')}>{pending?<Clock3 size={21} aria-hidden="true"/>:<MapPin size={21} aria-hidden="true"/>}</span>
    <div><h2 id="coordinates-title">{pending?'Coordinates awaiting approval':verified?'Coordinates saved':'Add coordinates'}</h2><p id="coordinates-retailer">{retailer.name}</p></div>
    <button type="button" className="coordinates-close" aria-label="Close coordinates" disabled={busy} onClick={close}><X size={21}/></button>
   </header>
   {pending||verified?<><p className={pending?'coordinates-pending-message':'coordinates-tip'} role="status">{pending?<><strong>{pending.author||'A team member'}</strong> already added coordinates for this shop. They’re waiting for admin approval.</>:'This shop already has saved coordinates.'}</p>
    <button type="button" className="primary full" onClick={close}>Done</button></>:<>
   <p className="coordinates-tip">At the shop? Fetch your current location, or paste the shop’s GPS coordinates.</p>
   <fieldset disabled={busy}>
    <LocationField value={value} onChange={next=>{setValue(next);setError('');}} coordinatesOnly onWaiting={setWaiting}/>
   </fieldset>
   {error&&<p className="form-error" role="alert">{error}</p>}
   <button className="primary full" disabled={busy||waiting||!value.trim()}>
    {busy?<LoaderCircle className="spin" size={18} aria-hidden="true"/>:<Check size={18} aria-hidden="true"/>}
    {busy?'Saving…':admin?'Save coordinates':'Submit coordinates'}
   </button>
   {!admin&&<p className="coordinates-review">An admin will review the coordinates after you submit them.</p>}</>}
  </form>
 </dialog>;
}
