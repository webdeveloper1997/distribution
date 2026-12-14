'use client';
import {useEffect,useRef,useState} from 'react';
import {Wallet} from 'lucide-react';
import {collection,limit,onSnapshot,orderBy,query,where} from '@/lib/firestore';
import {db} from '@/lib/firebase';
import {money} from '@/lib/ledger';
import {answerDSRCash,type DSRCashRequest} from '@/lib/dsr-cash-requests';
import {useAccount} from './auth-gate';
import {useTagDialog} from './tag-chooser';

export default function DSRCashInbox(){
 const {profile,offline}=useAccount();
 const [rows,setRows]=useState<DSRCashRequest[]>([]),[recent,setRecent]=useState<DSRCashRequest[]>([]),[ready,setReady]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [selected,setSelected]=useState<{row:DSRCashRequest;approve:boolean}|null>(null),[busy,setBusy]=useState(false),[attempt,setAttempt]=useState(0);
 const saving=useRef(false);
 useEffect(()=>{
  setReady(false);
  const pending=onSnapshot(query(collection(db,'dsrCashRequests'),where('status','in',['pending','not-received'])),{includeMetadataChanges:true},snapshot=>{
   setReady(!snapshot.metadata.fromCache&&!snapshot.metadata.hasPendingWrites);
   setRows(snapshot.docs.map(d=>({...d.data(),id:d.id}) as DSRCashRequest).sort((a,b)=>b.date.localeCompare(a.date)));
  },()=>setError('Could not load DSR cash requests.'));
  const history=onSnapshot(query(collection(db,'dsrCashRequests'),orderBy('approvedAt','desc'),limit(20)),snapshot=>{
   setRecent(snapshot.docs.map(d=>({...d.data(),id:d.id}) as DSRCashRequest).filter(row=>row.status==='received').slice(0,5));
  },()=>setRecent([]));
  return()=>{pending();history();};
 },[profile.uid,attempt]);
 async function answer(received:boolean){
  if(!selected||saving.current||offline||!ready)return;
  saving.current=true;setBusy(true);setError('');setNotice('');
  try{
   const result=await answerDSRCash(db,profile,selected.row,received);
   setNotice(result==='received'?'Cash receipt confirmed. Cash in hand has been updated.':'Marked as not received. You can confirm once the cash arrives.');
   setSelected(null);
  }catch(reason){setError((reason as Error).message);}
  finally{saving.current=false;setBusy(false);}
 }
 const byDate=new Map<string,DSRCashRequest[]>();
 for(const row of rows)byDate.set(row.date,[...(byDate.get(row.date)??[]),row]);
 return <section aria-label="DSR cash receipts">
  {!selected&&error&&<p className="alert" role="alert">{error} <button className="text-button" onClick={()=>{setError('');setAttempt(n=>n+1);}}>Retry</button></p>}
  {notice&&<p className="inventory-save-notice" role="status">{notice}</p>}
  {!!rows.length&&<div className="staff-transfer-list">
   <h2>Cash verified in DSR</h2>
   {[...byDate].map(([date,items])=><section key={date} aria-label={'DSR '+date}>
    <div className="dsr-cash-inbox-date"><strong>{date}</strong><b>PKR {money(items.reduce((sum,row)=>sum+row.amount,0))}</b></div>
    {items.map(row=><article className="staff-transfer-card pending" key={row.id}>
     <div className="staff-transfer-top"><span className="staff-transfer-icon"><Wallet size={21}/></span><div><strong>{row.staffName}</strong><small>Verified by {row.approvedName}</small></div><b>PKR {money(row.amount)}</b></div>
     <span className="staff-transfer-status pending">{row.status==='not-received'?'Not received yet':'Awaiting receipt'}</span>
     <div className="staff-transfer-actions">
      <button className="primary small" disabled={!ready||offline} onClick={()=>{setError('');setSelected({row,approve:true});}}>Approve</button>
      {row.status==='pending'&&<button className="secondary small" disabled={!ready||offline} onClick={()=>{setError('');setSelected({row,approve:false});}}>Reject</button>}
     </div>
    </article>)}
   </section>)}
  </div>}
  {!!recent.length&&<details className="settlement-section"><summary>Recent DSR cash receipts</summary>{recent.map(row=><p key={row.id}>{row.date} · {row.staffName} · Rs {money(row.amount)} · Received by {row.receivedName}</p>)}</details>}
  {selected&&<ReceiptDialog row={selected.row} approve={selected.approve} busy={busy} disabled={!ready||offline} error={error}
   onClose={()=>{if(!saving.current){setError('');setSelected(null);}}} onAnswer={answer}/>}
 </section>;
}
function ReceiptDialog({row,approve,busy,disabled,error,onClose,onAnswer}:{row:DSRCashRequest;approve:boolean;busy:boolean;disabled:boolean;error:string;onClose:()=>void;onAnswer:(answer:boolean)=>Promise<void>}){
 const panel=useRef<HTMLElement>(null);
 useTagDialog(panel,onClose);
 return <div className="tag-dialog-backdrop staff-transfer-backdrop"><section ref={panel} className="tag-dialog staff-transfer-dialog" role="dialog" aria-modal="true" aria-label="Confirm DSR cash">
  <div className="form-heading"><h2>{approve?'Did you receive this cash?':'Mark cash as not received?'}</h2><button className="text-button" disabled={busy} onClick={onClose}>Close</button></div>
  <p className="staff-transfer-confirm-amount">PKR {money(row.amount)}</p>
  <p>{row.staffName} · DSR {row.date}</p>
  {error&&<p className="alert" role="alert">{error}</p>}
  <div className="review-actions"><button className="secondary" disabled={busy} onClick={onClose}>Back</button><button className="primary" disabled={busy||disabled} onClick={()=>void onAnswer(approve)}>{busy?'Saving…':approve?'Yes, received':'No, not received'}</button></div>
 </section></div>;
}
