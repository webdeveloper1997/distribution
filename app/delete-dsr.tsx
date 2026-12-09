'use client';
import {lockBodyScroll} from '@/lib/body-scroll-lock';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {updateDoc,deleteDoc,doc,serverTimestamp} from '@/lib/firestore';
import {Trash2,X} from 'lucide-react';
import {db} from '@/lib/firebase';
import type {DSR} from '@/lib/dsr';
import {useAppNavigation} from './app-navigation';

// The database requires this code to authorize deletion of this report. This is not user authentication.
const deletionCode='1997';
export default function DeleteDSR({report,onDeleted}:{report:DSR;onDeleted:(id:string)=>void}){
 const {back}=useAppNavigation();
 const [code,setCode]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [viewport,setViewport]=useState<{top:number;left:number;width:number;height:number}|null>(null);
 const input=useRef<HTMLInputElement>(null),dialog=useRef<HTMLElement>(null),submitting=useRef(false);
 useLayoutEffect(()=>{
  const visible=window.visualViewport;
  const update=()=>setViewport({top:visible?.offsetTop??0,left:visible?.offsetLeft??0,width:visible?.width??window.innerWidth,height:visible?.height??window.innerHeight});
  update();visible?.addEventListener('resize',update);visible?.addEventListener('scroll',update);window.addEventListener('resize',update);
  const unlockScroll=lockBodyScroll();input.current?.focus({preventScroll:true});
  return()=>{visible?.removeEventListener('resize',update);visible?.removeEventListener('scroll',update);window.removeEventListener('resize',update);unlockScroll();};
 },[]);
 useEffect(()=>{input.current?.scrollIntoView({block:'nearest'});},[error,viewport?.height]);
 useEffect(()=>{const onKey=(event:KeyboardEvent)=>{
  if(event.key==='Escape'&&!submitting.current){event.preventDefault();back();}
  if(event.key!=='Tab')return;
  const items=dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled)');if(!items?.length)return;
  const first=items[0],last=items[items.length-1];
  if(event.shiftKey&&(document.activeElement===first||!dialog.current?.contains(document.activeElement))){event.preventDefault();last.focus();}
  else if(!event.shiftKey&&(document.activeElement===last||!dialog.current?.contains(document.activeElement))){event.preventDefault();first.focus();}
 };document.addEventListener('keydown',onKey);return()=>document.removeEventListener('keydown',onKey);},[back]);
 async function remove(event:React.FormEvent){
  event.preventDefault();if(submitting.current)return;setError('');
  if(code!==deletionCode){setError('Incorrect code. The report was not deleted.');setCode('');input.current?.focus();return;}
  if(!navigator.onLine){setError('Connect to the internet to delete this report.');return;}
  submitting.current=true;setBusy(true);
  try{const ref=doc(db,'dailySalesReports',report.id);
   await updateDoc(ref,{deleteAuthorizedAt:serverTimestamp(),deletionCode:code});
   if(!navigator.onLine)throw Error('Deletion was not completed. Connect and retry; your report is still saved.');
   await deleteDoc(ref);onDeleted(report.id);}
  catch(error){setError(error instanceof Error?error.message:'Could not delete this report. Please try again.');setCode('');}
  finally{submitting.current=false;setBusy(false);}
 }
 return <div className="dsr-delete-viewport" style={viewport?{top:viewport.top,left:viewport.left,width:viewport.width,height:viewport.height}:undefined}><section ref={dialog} className="dsr-delete-dialog" role="dialog" aria-modal="true" aria-labelledby="delete-dsr-title" aria-describedby="delete-dsr-description"><div className="dsr-delete-heading"><h2 id="delete-dsr-title">Delete this report?</h2><button type="button" className="icon-button" aria-label="Close delete report" disabled={busy} onClick={back}><X size={20}/></button></div><p className="dsr-delete-report" dir="auto">{report.date} · {report.route}</p><p id="delete-dsr-description">This permanently deletes the entire DSR from the database. Your separately entered retailer ledger entries stay unchanged.</p><form onSubmit={remove}><div className="dsr-delete-fields">{error&&<div className="alert" role="alert">{error}</div>}<label htmlFor="dsr-delete-code">Deletion code<input ref={input} id="dsr-delete-code" type="password" inputMode="numeric" enterKeyHint="done" autoComplete="off" maxLength={4} required value={code} disabled={busy} onChange={e=>setCode(e.target.value)} aria-invalid={!!error} placeholder="Enter your code"/></label></div><div className="dsr-delete-buttons"><button type="button" className="secondary" disabled={busy} onClick={back}>Cancel</button><button type="submit" className="danger-button" disabled={busy}><Trash2 size={17}/>{busy?'Deleting…':'Delete permanently'}</button></div></form></section></div>;
}
