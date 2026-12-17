'use client';
import {useEffect,useState} from 'react';
import {collection,doc,onSnapshot,query,serverTimestamp,updateDoc,where} from '@/lib/firestore';
import {db} from '@/lib/firebase';
import {money} from '@/lib/ledger';
import {CASH_ACCOUNTS} from '@/lib/cash-accounts';
import type {StaffTransfer} from '@/lib/staff-transfers';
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
export default function MyWallet(){
 const {profile}=useAccount(),admin=profile.role==='admin';
 const [rows,setRows]=useState<StaffTransfer[]>(),[ready,setReady]=useState(false),[error,setError]=useState('');
 useEffect(()=>{
  const ref=collection(db,'staffCashTransfers');
  return onSnapshot(admin?query(ref,where('walletAmount','>',0)):query(ref,where('recipientId','==',profile.uid)),{includeMetadataChanges:true},snapshot=>{
   setRows(snapshot.docs.map(d=>({...d.data(),id:d.id} as StaffTransfer)).filter(r=>r.status==='received'&&!!r.walletAmount).sort((a,b)=>b.date.localeCompare(a.date)));
   setReady(!snapshot.metadata.fromCache&&!snapshot.metadata.hasPendingWrites);
  },()=>{setReady(false);setError('Could not load wallet records. Reopen this screen to retry.');});
 },[profile.uid,admin]);
 const held=rows?.filter(r=>!r.walletDeposit);
 const pending=held?.filter(r=>r.walletRequestedAccount).reduce((sum,r)=>sum+(r.walletAmount??0),0)??0;
 const available=held?.filter(r=>!r.walletRequestedAccount).reduce((sum,r)=>sum+(r.walletAmount??0),0)??0;
 return <section className="staff-transfers-page">
  {error&&<p role="alert">{error}</p>}
  <div className="staff-transfer-available"><span>{admin?'All staff wallets held':'Available from split handovers'}</span><strong>PKR {rows?money(admin?available+pending:available):'—'}</strong><small>PKR {money(pending)} awaiting deposit confirmation</small></div>
  {!ready&&<p role="status">Waiting for the wallet to sync…</p>}
  <p className="input-hint">These amounts come from accepted split handovers.</p>
  {admin&&<p className="input-hint">Confirm company deposits under Cash handovers.</p>}
  <div className="staff-transfer-list">{rows?.map(row=><WalletReceipt key={row.id} row={row} ready={ready} own={row.recipientId===profile.uid}/>)}</div>
 </section>;
}
