'use client';
import {useEffect,useRef,useState} from 'react';

import {collection,onSnapshot} from '@/lib/firestore';
import {db} from '@/lib/firebase';
import {money} from '@/lib/ledger';
import {answerDSRCash,closeForwardedCashRequest,type DSRCashRequest} from '@/lib/dsr-cash-requests';
import type {StaffTransfer} from '@/lib/staff-transfers';
import CashHandoverCard from './cash-handover-card';
import {handoverTime} from '@/lib/handover-order';
import {useAccount} from './auth-gate';
import {useTagDialog} from './tag-chooser';

export function useDSRCashCards(enabled:boolean){
 const {scope,profile,offline}=useAccount();
 const [rows,setRows]=useState<DSRCashRequest[]>([]),[ready,setReady]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [selected,setSelected]=useState<{row:DSRCashRequest;approve:boolean}|null>(null),[busy,setBusy]=useState(false),[attempt,setAttempt]=useState(0);
 const saving=useRef(false);
 const [available,setAvailable]=useState<Record<string,number>>({});
 const [cleared,setCleared]=useState<string[]>([]),[transfers,setTransfers]=useState<StaffTransfer[]>([]);
 useEffect(()=>{
  setTransfers([]);if(!enabled)return;
  return onSnapshot(collection(db,'staffCashTransfers'),{includeMetadataChanges:true},s=>setTransfers(s.metadata.fromCache||s.metadata.hasPendingWrites?[]:s.docs.map(d=>({...d.data(),id:d.id}) as StaffTransfer)),()=>setTransfers([]));
 },[scope,enabled]);
 useEffect(()=>{
  if(!enabled||!ready||offline)return;
  for(const row of rows)if(['pending','not-received'].includes(row.status)&&cleared.includes(row.staffId)){
   const transfer=transfers.find(t=>t.senderId===row.staffId&&t.status==='received'&&t.recipientKind==='staff');
   if(transfer)void closeForwardedCashRequest(db,profile.uid,row,transfer).catch(()=>setError('Could not reconcile forwarded cash requests. Reopen Cash handovers to retry.'));
  }
 },[scope,enabled,ready,offline,rows,cleared,transfers,profile.uid]);
 useEffect(()=>{
  setAvailable({});setCleared([]);
  if(!enabled)return;
  return onSnapshot(collection(db,'staffCashAccounts'),{includeMetadataChanges:true},snapshot=>{
   if(snapshot.metadata.fromCache||snapshot.metadata.hasPendingWrites){setAvailable({});setCleared([]);return;}
   setCleared(snapshot.docs.filter(d=>d.data().balance===0&&d.data().pending===0&&(d.data().handoverReserved??0)===0).map(d=>d.id));
   setAvailable(Object.fromEntries(snapshot.docs.map(d=>[d.id,Math.max(0,(d.data().balance??0)-(d.data().handoverReserved??0))])));
  },()=>setAvailable({}));
 },[scope,enabled,attempt]);
 useEffect(()=>{
  setRows([]);setReady(false);setError('');
  if(!enabled)return;
  return onSnapshot(collection(db,'dsrCashRequests'),{includeMetadataChanges:true},snapshot=>{
   setReady(!snapshot.metadata.fromCache&&!snapshot.metadata.hasPendingWrites);
   setRows(snapshot.docs.map(d=>({...d.data(),id:d.id}) as DSRCashRequest).filter(row=>!['superseded','forwarded'].includes(row.status)));
  },()=>{setReady(false);setError('Could not load DSR cash requests.');});
 },[scope,enabled,attempt]);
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
 const cards=rows.filter(row=>row.status==='received'||(available[row.staffId]??0)>=row.amount).map(row=>{
  const received=row.status==='received';
  return {id:'dsr-'+row.id,date:row.date,time:row.approvedAt,card:<CashHandoverCard name={row.staffName} amount={row.amount}
   context={row.date+' · Cash handover'} tone={received?'received':'pending'}
   status={received?'Received':row.status==='not-received'?'Not received yet':'Awaiting receipt'}
   details={<><p className="staff-transfer-proof">Recorded {handoverTime(row.approvedAt)}</p>{received&&<p className="staff-transfer-proof">Received by {row.receivedName??'Admin'} · {handoverTime(row.receivedAt)}</p>}</>}
   actions={!received&&<>
    <button className="primary small" disabled={!ready||offline} onClick={()=>{setError('');setSelected({row,approve:true});}}>Approve</button>
    {row.status==='pending'&&<button className="secondary small" disabled={!ready||offline} onClick={()=>{setError('');setSelected({row,approve:false});}}>Reject</button>}
   </>}/>};
 });
 return {cards,waiting:rows.some(row=>['pending','not-received'].includes(row.status)&&(available[row.staffId]??0)>=row.amount),feedback:<>
  {!selected&&error&&<p className="alert" role="alert">{error} <button className="text-button" onClick={()=>{setError('');setAttempt(n=>n+1);}}>Retry</button></p>}
  {notice&&<p className="inventory-save-notice" role="status">{notice}</p>}
  {selected&&<ReceiptDialog row={selected.row} approve={selected.approve} busy={busy} disabled={!ready||offline} error={error}
   onClose={()=>{if(!saving.current){setError('');setSelected(null);}}} onAnswer={answer}/>}
 </>};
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
