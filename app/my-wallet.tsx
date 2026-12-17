'use client';
import {useEffect,useState} from 'react';
import {collection,doc,onSnapshot,query,serverTimestamp,setDoc,updateDoc,where} from '@/lib/firestore';
import {db} from '@/lib/firebase';
import {money,today,type Entry} from '@/lib/ledger';
import {CASH_ACCOUNTS} from '@/lib/cash-accounts';
import type {StaffTransfer} from '@/lib/staff-transfers';
import {confirmRecoveryDeposit,type WalletRecoveryDeposit} from '@/lib/wallet-recovery';
import {useAccount} from './auth-gate';

const destinations=CASH_ACCOUNTS.filter(a=>a.id==='muhammad-easypaisa'||a.id.startsWith('albaraka'));
function WalletReceipt({row,ready,own}:{row:StaffTransfer;ready:boolean;own:boolean}){
 const [account,setAccount]=useState('muhammad-easypaisa'),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function record(){
  setBusy(true);setError('');
  try{
   await updateDoc(doc(db,'staffCashTransfers',row.id),{walletRequestedAccount:account,walletRequestedAt:serverTimestamp()});
  }catch(e){setError(e instanceof Error?e.message:'Could not submit wallet deposit.');}
  finally{setBusy(false);}
 }
 return <article className="staff-transfer-card">
  <strong>{row.senderName} → {row.recipientName} · PKR {money(row.walletAmount??0)}</strong>
  <p>{row.date} · {row.walletDeposit?'Deposited':row.walletRequestedAccount?'Awaiting admin confirmation':'Held in staff wallet'}</p>
  {row.walletRequestedAccount&&<p>{destinations.find(a=>a.id===row.walletRequestedAccount)?.name}</p>}
  {own&&!row.walletDeposit&&!row.walletRequestedAccount&&<form onSubmit={e=>{e.preventDefault();if(!busy&&ready)void record();}}>
   <label>Company account<select value={account} onChange={e=>setAccount(e.target.value)}>
    {destinations.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
   </select></label>
   <button className="primary" disabled={!ready||busy}>Record money sent</button>
   <p className="input-hint">Send the money through your payment app before recording it here.</p>
  </form>}
  {error&&<p className="alert" role="alert">{error}</p>}
 </article>;
}
export default function MyWallet({entries}:{entries:Entry[]}){
 const {profile}=useAccount(),admin=profile.role==='admin';
 const [rows,setRows]=useState<StaffTransfer[]>(),[ready,setReady]=useState(false),[error,setError]=useState('');
 useEffect(()=>{
  const ref=collection(db,'staffCashTransfers');
  return onSnapshot(admin?query(ref,where('walletAmount','>',0)):query(ref,where('recipientId','==',profile.uid)),{includeMetadataChanges:true},snapshot=>{
   setRows(snapshot.docs.map(d=>({...d.data(),id:d.id} as StaffTransfer)).filter(r=>r.status==='received'&&!!r.walletAmount).sort((a,b)=>b.date.localeCompare(a.date)));
   setReady(!snapshot.metadata.fromCache&&!snapshot.metadata.hasPendingWrites);
  },()=>{setReady(false);setError('Could not load wallet records. Reopen this screen to retry.');});
 },[profile.uid,admin]);
 const [recoveries,setRecoveries]=useState<Map<string,WalletRecoveryDeposit>>();
 const [recoveryError,setRecoveryError]=useState('');
 useEffect(()=>{
  const collectionRef=collection(db,'walletRecoveryDeposits');
  return onSnapshot(admin?collectionRef:query(collectionRef,where('owner','==',profile.uid)),{includeMetadataChanges:true},snapshot=>{
   if(!snapshot.metadata.fromCache&&!snapshot.metadata.hasPendingWrites)setRecoveries(new Map(snapshot.docs.map(d=>[d.id,{...d.data(),id:d.id} as WalletRecoveryDeposit])));
  },()=>setRecoveryError('Could not load recovery deposits. Reopen the wallet to retry.'));
 },[profile.uid,admin]);
 const walletEntries=entries.filter(e=>e.walletReceipt&&e.status!=='cancelled'&&(admin||(e.submittedBy??e.createdBy)===profile.uid));
 const availableRecoveries=walletEntries.filter(e=>e.status==='approved'&&!recoveries?.has(e.id)).reduce((sum,e)=>sum+e.amount,0);
 const pendingRecoveries=walletEntries.filter(e=>e.status==='pending').reduce((sum,e)=>sum+e.amount,0);
 const recoveryDeposits=[...recoveries?.values()??[]].filter(d=>!d.confirmedAt).reduce((sum,d)=>sum+d.amount,0);
 const held=rows?.filter(r=>!r.walletDeposit);
 const pending=held?.filter(r=>r.walletRequestedAccount).reduce((sum,r)=>sum+(r.walletAmount??0),0)??0;
 const available=held?.filter(r=>!r.walletRequestedAccount).reduce((sum,r)=>sum+(r.walletAmount??0),0)??0;
 return <section className="staff-transfers-page">
  {(error||recoveryError)&&<p role="alert">{error||recoveryError}</p>}
  <div className="staff-transfer-available"><span>{admin?'All staff wallets held':'Available wallet balance'}</span><strong>PKR {rows&&recoveries?money(available+availableRecoveries+(admin?pending+recoveryDeposits:0)):'—'}</strong><small>PKR {money(pending+recoveryDeposits)} awaiting deposit confirmation</small></div>
  {!ready&&<p role="status">Waiting for the wallet to sync…</p>}
  {!!pendingRecoveries&&<p>PKR {money(pendingRecoveries)} awaiting recovery approval</p>}
  {admin&&<p className="input-hint">Confirm company deposits under Cash handovers.</p>}
  <div className="staff-transfer-list">{walletEntries.map(entry=><RecoveryWalletRow key={entry.id} entry={entry} request={recoveries?.get(entry.id)} ready={!!recoveries&&!recoveryError} admin={admin}/>)}{rows?.map(row=><WalletReceipt key={row.id} row={row} ready={ready} own={row.recipientId===profile.uid}/>)}</div>
 </section>;
}

function RecoveryWalletRow({entry,request,ready,admin}:{entry:Entry;request?:WalletRecoveryDeposit;ready:boolean;admin:boolean}){
 const {profile}=useAccount();
 const [account,setAccount]=useState('muhammad-easypaisa'),[date,setDate]=useState(today()),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const own=(entry.submittedBy??entry.createdBy)===profile.uid;
 const canRequest=entry.status==='approved'&&own&&!request;
 const canConfirm=admin&&request&&!request.confirmedAt;
 async function save(){
  setBusy(true);setError('');
  try{
   if(canConfirm)await confirmRecoveryDeposit(db,profile.uid,entry.id,date);
   else if(canRequest)await setDoc(doc(db,'walletRecoveryDeposits',entry.id),{owner:profile.uid,amount:entry.amount,account,requestedAt:serverTimestamp()});
  }catch(e){setError(e instanceof Error?e.message:'Could not update wallet deposit.');}
  finally{setBusy(false);}
 }
 return <article className="staff-transfer-card">
  <strong>Recovery {entry.number??''} · PKR {money(entry.amount)}</strong>
  <p>{entry.date} · {request?.confirmedAt?'Deposited':request?'Awaiting deposit confirmation':entry.status==='approved'?'Available':'Awaiting recovery approval'}</p>
  {request&&<p>{destinations.find(a=>a.id===request.account)?.name}</p>}
  {(canRequest||canConfirm)&&<form onSubmit={e=>{e.preventDefault();if(ready&&!busy)void save();}}>
   {canRequest&&<><label>Company account<select value={account} onChange={e=>setAccount(e.target.value)}>
    {destinations.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
   </select></label><p className="input-hint">Send the money through your payment app before recording it here.</p></>}
   {canConfirm&&<label>Deposit date<input required type="date" value={date} max={today()} onChange={e=>setDate(e.target.value)}/></label>}
   <button className="primary" disabled={!ready||busy}>{canConfirm?'Confirm deposit':'Record money sent'}</button>
  </form>}
  {error&&<p role="alert">{error}</p>}
 </article>;
}
