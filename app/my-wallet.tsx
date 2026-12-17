'use client';
import {useEffect,useRef,useState} from 'react';
import {collection,doc,onSnapshot,query,serverTimestamp,setDoc,updateDoc,where} from '@/lib/firestore';
import {db} from '@/lib/firebase';
import {money,parseAmount,today,type Entry} from '@/lib/ledger';
import {CASH_ACCOUNTS,cashAccountName} from '@/lib/cash-accounts';
import type {StaffTransfer} from '@/lib/staff-transfers';
import {confirmRecoveryDeposit,type WalletRecoveryDeposit} from '@/lib/wallet-recovery';
import {staffCashSummary} from '@/lib/staff-cash-summary';
import {isLegacyStaffCash} from '@/lib/staff-cash-effects';
import type {Expense,StaffCash} from '@/lib/expenses';
import {previewIncomingHandovers} from '@/lib/wallet-handover-preview';
import {useStaffDirectory} from '@/lib/use-staff-directory';
import CashHandoverCard from './cash-handover-card';
import {handoverDate,handoverTime} from '@/lib/handover-order';
import {testHandoverRecipient} from '@/lib/test-workspace-model';
import {useAccount} from './auth-gate';

const destinations=CASH_ACCOUNTS.filter(a=>a.id==='muhammad-easypaisa'||a.id.startsWith('albaraka'));
type Portion={id:string;amount:number;source:'handover'|'recovery'};
export default function MyWallet({entries}:{entries:Entry[]}){
 const {profile,scope,testing}=useAccount();
 const sampleRecipient=testing?testHandoverRecipient(profile.role):'';
 const uid=profile.uid;
 const [cash,setCash]=useState<StaffCash>();
 const [sampleCash,setSampleCash]=useState<StaffCash>();
 const [sampleHandovers,setSampleHandovers]=useState<StaffTransfer[]>([]);
 const [expenses,setExpenses]=useState<Expense[]>();
 const [handovers,setHandovers]=useState<StaffTransfer[]>();
 const [deposits,setDeposits]=useState<Set<string>>();
 const [accountantRows,setAccountantRows]=useState<Portion[]>();
 const [open,setOpen]=useState(false),[selection,choose]=useState(''),[account,setAccount]=useState('muhammad-easypaisa'),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const locked=useRef(false);
 useEffect(()=>{
  setSampleCash(undefined);setSampleHandovers([]);setCash(undefined);setExpenses(undefined);setHandovers(undefined);setDeposits(undefined);setAccountantRows(undefined);setError('');
  const fail=()=>setError('Wallet could not sync. Reopen to retry.');
  const stop=[
   onSnapshot(doc(db,'staffCashAccounts',uid),{includeMetadataChanges:true},s=>{
    if(!s.metadata.fromCache)setCash({id:uid,balance:0,pending:0,...s.data()} as StaffCash);
   },fail),
   onSnapshot(query(collection(db,'expenses'),where('staffId','==',uid),where('staffVisible','==',true),where('account','==','staff'),where('status','==','pending')),{includeMetadataChanges:true},s=>{
    if(!s.metadata.fromCache)setExpenses(s.docs.map(d=>({...d.data(),id:d.id} as Expense)));
   },fail),
   onSnapshot(query(collection(db,'staffCashTransfers'),where('recipientId','==',uid)),s=>setHandovers(s.docs.map(d=>({...d.data(),id:d.id} as StaffTransfer))),fail),
   onSnapshot(query(collection(db,'walletRecoveryDeposits'),where('owner','==',uid)),s=>setDeposits(new Set(s.docs.filter(d=>!d.data().rejectedAt).map(d=>d.id))),fail)
  ];
  if(sampleRecipient){
   stop.push(onSnapshot(doc(db,'staffCashAccounts',sampleRecipient),{includeMetadataChanges:true},s=>{
    if(!s.metadata.fromCache)setSampleCash({id:sampleRecipient,balance:0,pending:0,...s.data()} as StaffCash);
   },fail));
   stop.push(onSnapshot(query(collection(db,'staffCashTransfers'),where('recipientId','==',sampleRecipient)),s=>{
    setSampleHandovers(s.docs.map(d=>({...d.data(),id:d.id} as StaffTransfer)));
   },fail));
  }
  if(profile.role==='accountant'){
   stop.push(onSnapshot(query(collection(db,'approvalRequests'),where('uid','==',uid)),s=>setAccountantRows(s.docs.flatMap(d=>{
    const row=d.data();
    return row.status==='pending'&&Number.isSafeInteger(row.walletAmount)&&row.walletAmount>0?[{id:d.id,amount:row.walletAmount,source:'recovery' as const}]:[];
   })),fail));
  }
  return ()=>stop.forEach(unsubscribe=>unsubscribe());
 },[scope,uid,profile.role,sampleRecipient]);
 const sources=new Map<string,Portion>();
 for(const row of accountantRows??[])sources.set(row.id,row);
 for(const e of entries){
  if(e.walletReceipt&&(e.submittedBy??e.createdBy)===uid){
   if(e.status==='cancelled')sources.delete(e.id);
   else sources.set(e.id,{id:e.id,amount:e.amount,source:'recovery'});
  }
 }
 const incoming=[...handovers??[],...sampleHandovers];
 const preview=previewIncomingHandovers(incoming,uid,sampleRecipient);
 const available=[...[...sources.values()].filter(r=>!deposits?.has(r.id)),...incoming.flatMap(r=>r.status==='received'&&r.walletAmount&&!r.walletDeposit&&!r.walletRequestedAccount?[{id:r.id,amount:r.walletAmount,source:'handover' as const}]:[])??[]];
 const total=available.reduce((sum,r)=>sum+r.amount,0);
 const legacyCash=entries.filter(e=>e.createdBy===uid&&isLegacyStaffCash(e)).reduce((n,e)=>n+e.amount,0);
 const cashHeld=staffCashSummary(cash,expenses??[],uid,legacyCash).remaining+(sampleCash?.balance??0);
 const cashReady=!!cash&&!!expenses&&(!sampleRecipient||!!sampleCash);
 const displayedCash=cashHeld+preview.cash,displayedWallet=total+preview.wallet;
 const balanceClass=preview.count?'pending-balance':'verified-balance';
 const ready=!!handovers&&!!deposits&&(profile.role!=='accountant'||!!accountantRows);
 const key=(r:Portion)=>r.source+'-'+r.id;
 const picked=selection?available.find(r=>key(r)===selection):available[0];
 async function requestDeposit(){
  if(!picked||locked.current||!ready)return;
  locked.current=true;setBusy(true);setError('');
  try{
   if(picked.source==='handover')await updateDoc(doc(db,'staffCashTransfers',picked.id),{walletRequestedAccount:account,walletRequestedAt:serverTimestamp()});
   else await setDoc(doc(db,'walletRecoveryDeposits',picked.id),{owner:uid,amount:picked.amount,account,requestedAt:serverTimestamp()});
   setOpen(false);choose('');
  }catch(reason){setError(reason instanceof Error?reason.message:'Transfer could not be recorded.');}
  finally{locked.current=false;setBusy(false);}
 }
 return <section className="staff-transfers-page">
  <div className="staff-transfer-available">
   <span>Cash held</span><strong className={balanceClass}>PKR {cashReady?money(displayedCash):'—'}</strong>
   <span>Wallet balance</span><strong className={balanceClass}>PKR {ready?money(displayedWallet):'—'}</strong>
   <span>Total held</span><strong className={balanceClass}>PKR {ready&&cashReady?money(displayedCash+displayedWallet):'—'}</strong>
   {!!preview.count&&<small role="status">Includes handover awaiting your acceptance</small>}
  </div>
  {error&&<p className="alert" role="alert">{error}</p>}
  {!open&&<button className="primary" disabled={!ready||!total} onClick={()=>setOpen(true)}>Transfer to company</button>}
  {open&&<form className="staff-transfer-card" onSubmit={e=>{e.preventDefault();void requestDeposit();}}>
   <label>Amount<select value={picked?key(picked):''} onChange={e=>choose(e.target.value)}>{available.map((r,i)=><option key={key(r)} value={key(r)}>PKR {money(r.amount)} · {i+1}</option>)}</select></label>
   <label>Company account<select value={account} onChange={e=>setAccount(e.target.value)}>{destinations.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
   <button className="primary" disabled={!picked||busy}>Record money sent</button>
   <button type="button" className="secondary" disabled={busy} onClick={()=>setOpen(false)}>Back</button>
  </form>}
 </section>;
}

export function useWalletDepositCards(){
 const {scope,profile}=useAccount();
 const staff=useStaffDirectory(scope);
 const [rows,setRows]=useState<WalletRecoveryDeposit[]>([]);
 const [busy,setBusy]=useState(''),[error,setError]=useState('');
 useEffect(()=>{
  setRows([]);setError('');
  if(profile.role!=='admin')return;
  return onSnapshot(collection(db,'walletRecoveryDeposits'),s=>setRows(s.docs.map(d=>({...d.data(),id:d.id} as WalletRecoveryDeposit))),()=>setError('Could not load wallet deposits.'));
 },[scope,profile.role]);
 const cards=rows.map(row=>({id:'wallet-'+row.id,date:handoverDate(row.requestedAt),time:row.requestedAt,
  card:<CashHandoverCard name={staff.find(p=>p.uid===row.owner)?.name??'Staff'} amount={row.amount} context={cashAccountName(row.account)+' · '+handoverTime(row.requestedAt)}
   status={row.confirmedAt?'Received':row.rejectedAt?'Rejected':'Awaiting deposit confirmation'} tone={row.confirmedAt?'received':row.rejectedAt?'cancelled':'pending'} details={!row.confirmedAt&&!row.rejectedAt&&<form onSubmit={async e=>{
    e.preventDefault();if(busy)return;
    const fields=new FormData(e.currentTarget);
    const reject=(e.nativeEvent as SubmitEvent).submitter?.getAttribute('value')==='reject';
    if(reject&&!window.confirm('Reject only if no money arrived. Return this amount to the staff wallet?'))return;
    setBusy(row.id);setError('');
    try{
     if(reject)await updateDoc(doc(db,'walletRecoveryDeposits',row.id),{rejectedAt:serverTimestamp()});
     else await confirmRecoveryDeposit(db,profile.uid,row.id,{date:String(fields.get('date')),reference:String(fields.get('reference')),amount:parseAmount(String(fields.get('amount')))});
    }
    catch(reason){setError(reason instanceof Error?reason.message:'Could not confirm deposit.');}
    finally{setBusy('');}
   }}>
    <label>Received date<input name="date" type="date" defaultValue={today()} max={today()} required/></label>
    <label>Amount received (PKR)<input name="amount" inputMode="decimal" required/></label>
    <label>Payment reference<input name="reference" maxLength={100} required/></label>
    <button className="primary" disabled={!!busy}>Confirm receipt</button>
    <button type="submit" className="secondary" value="reject" formNoValidate disabled={!!busy}>Reject transfer</button>
   </form>}/> }));
 return {cards,feedback:error&&<p className="alert" role="alert">{error}</p>};
}
