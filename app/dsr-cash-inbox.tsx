'use client';
import {useEffect,useRef,useState} from 'react';

import {collection,onSnapshot} from '@/lib/firestore';
import {db} from '@/lib/firebase';
import {money,parseAmount} from '@/lib/ledger';
import {answerDSRCash,closeForwardedCashRequest,dsrCashReceived,dsrCashRemaining,type DSRCashRequest} from '@/lib/dsr-cash-requests';
import styles from './dsr-cash-inbox.module.css';
import type {StaffTransfer} from '@/lib/staff-transfers';
import CashHandoverCard from './cash-handover-card';
import {handoverTime} from '@/lib/handover-order';
import {useAccount} from './auth-gate';
import {useTagDialog} from './tag-chooser';

export function useDSRCashCards(enabled:boolean){
 const {scope,profile,offline}=useAccount();
 const [rows,setRows]=useState<DSRCashRequest[]>([]),[ready,setReady]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [selected,setSelected]=useState<{row:DSRCashRequest;approve:boolean;partial?:boolean}|null>(null),[busy,setBusy]=useState(false),[attempt,setAttempt]=useState(0);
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
 async function answer(received:boolean,amount?:number){
  if(!selected||saving.current||offline||!ready)return;
  saving.current=true;setBusy(true);setError('');setNotice('');
  try{
   const result=await answerDSRCash(db,profile,selected.row,received,amount);
   setNotice(result==='received'?'Cash receipt confirmed. Cash in hand has been updated.':result==='partial'?'Receipt saved. The card shows the latest received and remaining amounts.':'Marked as not received. You can confirm once the cash arrives.');
   setSelected(null);
  }catch(reason){setError((reason as Error).message);}
  finally{saving.current=false;setBusy(false);}
 }
 const cards=rows.filter(row=>row.status==='received'||dsrCashReceived(row)>0||(available[row.staffId]??0)>0).map(row=>{
  const received=row.status==='received';
  return {id:'dsr-'+row.id,date:row.date,time:row.approvedAt,card:<CashHandoverCard name={row.staffName} amount={received?row.amount:dsrCashRemaining(row)}
   context={row.date+' · Cash handover'} tone={received?'received':'pending'}
   status={received?'Received':dsrCashReceived(row)>0?'Partially received':row.status==='not-received'?'Not received yet':'Awaiting receipt'}
   details={<><dl className={styles.totals}><div><dt>Total</dt><dd>Rs {money(row.amount)}</dd></div><div><dt>Received</dt><dd className={styles.received}>Rs {money(dsrCashReceived(row))}</dd></div><div><dt>Remaining</dt><dd className={dsrCashRemaining(row)?styles.remaining:styles.received}>Rs {money(dsrCashRemaining(row))}</dd></div></dl><p className="staff-transfer-proof">Recorded {handoverTime(row.approvedAt)}</p>{dsrCashReceived(row)>0&&<p className="staff-transfer-proof">Last received by {row.receivedName??'Admin'} · {handoverTime(row.receivedAt)}</p>}</>}
   actions={!received&&<>
    <button className="primary small" disabled={!ready||offline||(available[row.staffId]??0)<dsrCashRemaining(row)} onClick={()=>{setError('');setSelected({row,approve:true});}}>Approve</button>
    <button className="secondary small" disabled={!ready||offline||(available[row.staffId]??0)<=0} onClick={()=>{setError('');setSelected({row,approve:true,partial:true});}}>Record partial receipt</button>
    {row.status==='pending'&&<button className="secondary small" disabled={!ready||offline} onClick={()=>{setError('');setSelected({row,approve:false});}}>Reject</button>}
   </>}/>};
 });
 return {cards,waiting:rows.some(row=>['pending','not-received'].includes(row.status)&&(available[row.staffId]??0)>0),feedback:<>
  {!selected&&error&&<p className="alert" role="alert">{error} <button className="text-button" onClick={()=>{setError('');setAttempt(n=>n+1);}}>Retry</button></p>}
  {notice&&<p className="inventory-save-notice" role="status">{notice}</p>}
  {selected&&<ReceiptDialog key={selected.row.id+'-'+selected.partial} row={selected.row} approve={selected.approve} partial={selected.partial} busy={busy} disabled={!ready||offline} error={error}
   onClose={()=>{if(!saving.current){setError('');setSelected(null);}}} onAnswer={answer}/>}
 </>};
}

function ReceiptDialog({row,approve,partial=false,busy,disabled,error,onClose,onAnswer}:{row:DSRCashRequest;approve:boolean;partial?:boolean;busy:boolean;disabled:boolean;error:string;onClose:()=>void;onAnswer:(answer:boolean,amount?:number)=>Promise<void>}){
 const panel=useRef<HTMLElement>(null);
 const [amount,setAmount]=useState('');let parsed=0;try{parsed=amount?parseAmount(amount):0;}catch{}
 const remaining=dsrCashRemaining(row),valid=parsed>0&&parsed<=remaining;
 useTagDialog(panel,onClose);
 return <div className="tag-dialog-backdrop staff-transfer-backdrop"><section ref={panel} className="tag-dialog staff-transfer-dialog" role="dialog" aria-modal="true" aria-label="Confirm DSR cash">
  <div className="form-heading"><h2>{partial?'Record partial receipt':approve?'Did you receive this cash?':'Mark cash as not received?'}</h2><button className="text-button" disabled={busy} onClick={onClose}>Close</button></div>
  <p className="staff-transfer-confirm-amount">PKR {money(remaining)}</p>
  <p>{row.staffName} · DSR {row.date}</p>
  {partial&&<><label>Amount received (Rs)<input autoFocus inputMode="decimal" placeholder="Enter cash received" value={amount} disabled={busy} onChange={e=>setAmount(e.target.value)}/></label>{amount&&!valid&&<p className="alert" role="alert">Enter an amount greater than zero and no more than Rs {money(remaining)}.</p>}<p className={styles.preview}>Remaining after receipt <strong>Rs {money(valid?remaining-parsed:remaining)}</strong></p></>}
  {error&&<p className="alert" role="alert">{error}</p>}
  <div className="review-actions"><button className="secondary" disabled={busy} onClick={onClose}>Back</button><button className="primary" disabled={busy||disabled||partial&&!valid} onClick={()=>void onAnswer(approve,partial?parsed:undefined)}>{busy?'Saving…':partial?'Save receipt':approve?'Yes, received':'No, not received'}</button></div>
 </section></div>;
}
