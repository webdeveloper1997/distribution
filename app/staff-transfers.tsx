'use client';
import {useEffect,useRef,useState} from 'react';
import {ArrowDownLeft,ArrowLeftRight,Check,History,Plus,X} from 'lucide-react';
import {collection,doc,onSnapshot,query,serverTimestamp,updateDoc,where} from '@/lib/firestore';
import {db} from '@/lib/firebase';
import {hasAdminPermissions} from '@/lib/account-access';
import {readArchiveCache,saveArchiveCache} from '@/lib/ledger-cache';
import {readAllPages} from '@/lib/firestore-pages';
import {useStaffDirectory} from '@/lib/use-staff-directory';
import {money,parseAmount,today} from '@/lib/ledger';
import {staffTransferQueries} from '@/lib/staff-transfer-queries';
import {confirmWalletDeposit,writeStaffTransfer} from '@/lib/staff-transfer-writes';
import {cashTransferRecipient,type StaffTransfer,type TransferInput} from '@/lib/staff-transfers';
import {CASH_ACCOUNTS} from '@/lib/cash-accounts';
import {useWalletDepositCards} from './my-wallet';
import CashHandoverCard from './cash-handover-card';
import {useDSRCashCards} from './dsr-cash-inbox';
import {testHandoverRecipient} from '@/lib/test-workspace-model';
import {useAccount} from './auth-gate';
import {handoverTime as time,newestHandoverFirst} from '@/lib/handover-order';
import {useTagDialog} from './tag-chooser';
const failure=(e:unknown)=>e instanceof Error?e.message:'Could not update this handover.';
function useTransfers(){
 const {scope,profile,testing}=useAccount(),sampleRecipient=testing?testHandoverRecipient(profile.role):'',manage=hasAdminPermissions(profile.role);
 const [rows,setRows]=useState<StaffTransfer[]>([]),[count,setCount]=useState(30),[ready,setReady]=useState(false),[loaded,setLoaded]=useState(false),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
 useEffect(()=>{let active=true,stop=()=>{};setRows([]);setReady(false);setLoaded(false);setError('');
  void(async()=>{
   const key='staff-transfers-v2:'+profile.role,cached=await readArchiveCache<StaffTransfer[]>(scope,key).catch(()=>undefined);
   if(!active)return;if(cached){setRows(cached);setLoaded(true);}
   const pages=new Map<number,StaffTransfer[]>(),synced=new Set<number>(),queries=staffTransferQueries(db,profile.uid,manage,count,sampleRecipient);
   const stops=queries.map((q,index)=>onSnapshot(q,{includeMetadataChanges:true},snapshot=>{
    if(!active)return;
    if(snapshot.metadata.fromCache||snapshot.metadata.hasPendingWrites){synced.delete(index);setReady(false);return;}
    pages.set(index,snapshot.docs.map(d=>({...d.data(),id:d.id}) as StaffTransfer));synced.add(index);
    if(synced.size!==queries.length){setReady(false);return;}
    const all=[...new Map([...pages.values()].flat().map(row=>[row.id,row])).values()],next=(manage?all:all.sort((a,b)=>b.id.localeCompare(a.id))).slice(0,count);
    setRows(next);setReady(true);setLoaded(true);setError('');
    void saveArchiveCache(scope,key,next).catch(()=>{});
   },reason=>{if(active){synced.delete(index);setReady(false);setError(failure(reason));}}));
   stop=()=>stops.forEach(unsubscribe=>unsubscribe());
  })();return()=>{active=false;stop();};
 },[scope,profile.uid,profile.role,manage,count,attempt,sampleRecipient]);
 return {rows,ready,loaded,error,more:rows.length===count,loadMore:()=>setCount(n=>n+30),retry:()=>setAttempt(n=>n+1)};
}
export default function StaffTransfers(){
 const {profile,scope,testing}=useAccount(),sampleRecipient=testing?testHandoverRecipient(profile.role):'',data=useTransfers(),staff=useStaffDirectory(scope);
 const [wallet,setWallet]=useState<{balance:number;pending:number;handoverReserved:number}|null>(null),[walletReady,setWalletReady]=useState(false),[pendingExpenses,setPendingExpenses]=useState<number|null>(null),[expensesReady,setExpensesReady]=useState(false);
 const [deposit,setDeposit]=useState<StaffTransfer|null>(null);
 const [editing,setEditing]=useState<StaffTransfer|'new'|null>(null),[receiving,setReceiving]=useState<StaffTransfer|null>(null),[cancelling,setCancelling]=useState<StaffTransfer|null>(null),[history,setHistory]=useState<StaffTransfer|null>(null),[notice,setNotice]=useState('');
 useEffect(()=>{
  setWallet(null);setWalletReady(false);setPendingExpenses(null);setExpensesReady(false);if(profile.role!=='zic-salesperson')return;
  const walletStop=onSnapshot(doc(db,'staffCashAccounts',profile.uid),{includeMetadataChanges:true},s=>{setWallet({balance:s.data()?.balance??0,pending:s.data()?.pending??0,handoverReserved:s.data()?.handoverReserved??0});setWalletReady(!s.metadata.fromCache&&!s.metadata.hasPendingWrites);});
  const expenseStop=onSnapshot(query(collection(db,'expenses'),where('staffId','==',profile.uid),where('account','==','staff'),where('status','==','pending'),where('staffVisible','==',true)),{includeMetadataChanges:true},s=>{setPendingExpenses(s.docs.reduce((sum,d)=>sum+(d.data().amount??0),0));setExpensesReady(!s.metadata.fromCache&&!s.metadata.hasPendingWrites);});
  return()=>{walletStop();expenseStop();};
 },[scope,profile.uid,profile.role]);
 const available=wallet&&pendingExpenses!==null?wallet.balance+wallet.pending-wallet.handoverReserved-pendingExpenses:0;
 function done(message:string){setEditing(null);setReceiving(null);setCancelling(null);setDeposit(null);setNotice(message);}
 const dsr=useDSRCashCards(hasAdminPermissions(profile.role)),walletDeposits=useWalletDepositCards();
 const transferCards=data.rows.map(row=>{
  const canEdit=row.status!=='cancelled'&&!(row.status==='received'&&row.walletAmount)&&(profile.role==='admin'||row.status==='pending'&&row.senderId===profile.uid),canReceive=row.status==='pending'&&(row.recipientId===profile.uid||row.recipientId===sampleRecipient)&&profile.role===(row.recipientKind==='staff'?'salesman':'accountant');
  return {id:'staff-'+row.id,date:row.date,time:row.createdAt,card:<CashHandoverCard handoverId={row.id} name={row.senderName+' → '+row.recipientName}
   context={row.date+' · '+(row.recipientKind==='cash'?'Cash in hand':row.walletAmount?'Cash and wallet':'Staff cash')}
   amount={row.amount} tone={row.status}
   status={row.status==='pending'?'Awaiting receipt':row.status==='received'?'Received':'Cancelled'}
   details={<>
   <p className="staff-transfer-proof">Submitted by {row.createdBy===row.senderId?row.senderName:'Admin on behalf of '+row.senderName} · {time(row.createdAt)}</p>
   {row.status==='received'&&<p className="staff-transfer-proof">Received by {row.receivedName} · {time(row.receivedAt)}{row.receivedAmount!==row.amount&&<> · Acknowledged PKR {money(row.receivedAmount??0)}</>}</p>}
   {row.status==='received'&&row.lastReason&&<p className="staff-transfer-proof">Admin correction by {row.lastActorName} · {row.lastReason}</p>}
   {!!row.walletAmount&&<><dl className="cash-handover-split"><div><dt>Physical cash</dt><dd>Rs {money(row.amount-row.walletAmount)}</dd></div><div><dt>Staff wallet</dt><dd>Rs {money(row.walletAmount)}</dd></div></dl><p className="staff-transfer-proof">{row.status==='received'&&(row.walletDeposit?'Deposited to '+CASH_ACCOUNTS.find(a=>a.id===row.walletDeposit)?.name:row.walletRequestedAccount?'Sent to '+CASH_ACCOUNTS.find(a=>a.id===row.walletRequestedAccount)?.name+' · Awaiting confirmation':'Awaiting company deposit')}</p></>}
   {row.note&&<p className="staff-transfer-note">{row.note}</p>}
  </>} actions={<> {profile.role==='admin'&&row.status==='received'&&!!row.walletAmount&&!row.walletDeposit&&<button className="primary small" disabled={!data.ready} onClick={()=>setDeposit(row)}>Confirm wallet deposit</button>}{canReceive&&<button className="primary small" disabled={!data.ready} onClick={()=>setReceiving(row)}><ArrowDownLeft size={17}/>{row.walletAmount?'Confirm handover':'Receive cash'}</button>}{canEdit&&<button className="secondary small" disabled={!data.ready} onClick={()=>setEditing(row)}>Edit</button>}{canEdit&&row.status==='pending'&&<button className="text-button" disabled={!data.ready} onClick={()=>setCancelling(row)}>Cancel</button>}<button className="text-button" onClick={()=>setHistory(row)}><History size={16}/>History</button></>}/>};
 });
 const cards=[...transferCards,...dsr.cards,...walletDeposits.cards].sort(newestHandoverFirst);
 return <section className="staff-transfers-page">
 <div className="staff-transfer-toolbar">{profile.role==='zic-salesperson'&&<><div className="staff-transfer-available"><span>Cash to hand over</span><strong className={wallet?.pending||pendingExpenses?'pending-balance':'verified-balance'}>PKR {wallet&&pendingExpenses!==null?money(available):'—'}</strong>{!!wallet?.handoverReserved&&<small>PKR {money(wallet.handoverReserved)} awaiting receipt</small>}</div><button className="primary" disabled={!data.ready||!walletReady||!expensesReady} onClick={()=>{setNotice('');setEditing('new');}}><Plus size={19}/>Hand over cash</button></>}</div>
 {notice&&<p className="inventory-save-notice" role="status"><Check size={17}/>{notice}</p>}
 {data.error&&<p className="alert" role="alert">{data.error}<button className="text-button" onClick={data.retry}>Retry</button></p>}
 {!data.ready&&<p className="quiet">{data.loaded?'Saved handovers · connect to make changes.':'Loading handovers…'}</p>}
 {dsr.feedback}{walletDeposits.feedback}
 <div className="staff-transfer-list" aria-label="Cash handovers">
  {cards.map(({id,card})=><div key={id}>{card}</div>)}
 </div>
 {data.loaded&&!cards.length&&<div className="empty"><ArrowLeftRight size={28}/><p>No cash handovers.</p></div>}
 {data.more&&<button className="secondary full" onClick={data.loadMore}>Show more handovers</button>}
 {editing&&<TransferEditor key={editing==='new'?'new':editing.id} transfer={editing==='new'?null:editing} available={available} recipients={staff.filter(s=>s.active!==false&&s.uid!==profile.uid&&cashTransferRecipient(s.role,s.name))} onClose={()=>setEditing(null)} onSaved={()=>done(editing==='new'?'Cash handover submitted.':'Cash handover updated.')}/>}
 {receiving&&<TransferConfirmation transfer={receiving} receive onClose={()=>setReceiving(null)} onSaved={()=>done('Cash receipt confirmed.')}/>}
 {deposit&&<WalletDeposit row={deposit} onClose={()=>setDeposit(null)} onSaved={()=>done('Wallet deposit updated.')}/>}
 {cancelling&&<TransferConfirmation transfer={cancelling} receive={false} onClose={()=>setCancelling(null)} onSaved={()=>done('Cash handover cancelled.')}/>}
 {history&&<TransferHistory transfer={history} onClose={()=>setHistory(null)}/>}
 </section>;
}
function TransferDialog({title,busy=false,onClose,children}:{title:string;busy?:boolean;onClose:()=>void;children:React.ReactNode}){
 const panel=useRef<HTMLElement>(null);useTagDialog(panel,()=>{if(!busy)onClose();});
 return <div className="tag-dialog-backdrop staff-transfer-backdrop"><section ref={panel} className="tag-dialog staff-transfer-dialog" role="dialog" aria-modal="true" aria-label={title}><div className="form-heading"><h2>{title}</h2><button type="button" className="icon-button" aria-label="Close cash handover" disabled={busy} onClick={onClose}><X size={21}/></button></div>{children}</section></div>;
}
function TransferEditor({transfer,available,recipients,onClose,onSaved}: {transfer:StaffTransfer|null;available:number;recipients:{uid:string;name:string;role:string}[];onClose:()=>void;onSaved:()=>void}){
 const {profile}=useAccount(),[id]=useState(()=>transfer?.id??Date.now().toString().padStart(13,'0')+'-'+doc(collection(db,'staffCashTransfers')).id);
 const [recipient,setRecipient]=useState(transfer?.recipientId??''),[amount,setAmount]=useState(transfer?String(transfer.amount/100):''),[date,setDate]=useState(transfer?.date??today()),[note,setNote]=useState(transfer?.note??''),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),lock=useRef(false);
 const [walletPart,setWalletPart]=useState(transfer?.walletAmount?String(transfer.walletAmount/100):'');
 const acknowledged=transfer?.status==='received';
 return <TransferDialog title={transfer?'Edit cash handover':'Hand over cash'} busy={busy} onClose={onClose}><form onSubmit={async e=>{
  e.preventDefault();if(lock.current)return;setError('');
  try{
   if(!navigator.onLine)throw Error('Connect before recording a cash handover.');
   const target=recipients.find(r=>r.uid===recipient),input:TransferInput={recipientId:recipient,recipientName:acknowledged?transfer.recipientName:target?.name??'',recipientKind:acknowledged?transfer.recipientKind:target?.role==='accountant'?'cash':'staff',amount:parseAmount(amount),date,note,walletAmount:target?.role==='salesman'&&walletPart.trim()?parseAmount(walletPart):0};
   if(profile.role==='zic-salesperson'&&input.amount>available+(transfer?.amount??0))throw Error('Insufficient cash available after pending expenses and handovers.');
   lock.current=true;setBusy(true);await writeStaffTransfer(db,profile,id,transfer,'save',input,reason);onSaved();
  }catch(e){lock.current=false;setBusy(false);setError(failure(e));}
 }}><fieldset disabled={busy}>{acknowledged?<p className="staff-transfer-proof">Received by {transfer.receivedName} · {time(transfer.receivedAt)} · PKR {money(transfer.receivedAmount??0)}</p>:<label>Hand cash to<select aria-label="Cash recipient" required value={recipient} onChange={e=>setRecipient(e.target.value)}><option value="">Choose recipient</option>{recipients.map(r=><option key={r.uid} value={r.uid}>{r.name}{r.role==='accountant'?' · Cash in hand':' · Staff cash'}</option>)}</select></label>}<label>Total handover (PKR)<input aria-label="Handover amount" inputMode="decimal" required placeholder="0.00" value={amount} onChange={e=>setAmount(e.target.value)}/></label> {!acknowledged&&recipients.find(r=>r.uid===recipient)?.role==='salesman'&&<><label>Wallet portion (PKR)<input aria-label="Wallet portion" aria-describedby="wallet-portion-hint" inputMode="decimal" value={walletPart} onChange={e=>setWalletPart(e.target.value)} placeholder="Optional"/></label><p className="input-hint" id="wallet-portion-hint">Leave empty if only cash is submitted. Otherwise, enter the amount sent to the recipient’s wallet.</p></>}<label>Handover date<input aria-label="Handover date" required type="date" min="2026-11-28" max={today()} value={date} onChange={e=>setDate(e.target.value)}/></label><label>Note (optional)<input maxLength={500} value={note} onChange={e=>setNote(e.target.value)}/></label>{acknowledged&&<label>Correction reason<textarea aria-label="Handover correction reason" required maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)}/></label>}{error&&<p className="alert" role="alert">{error}</p>}<button className="primary full" disabled={busy}>{busy?'Saving…':transfer?'Save changes':'Submit handover'}</button></fieldset></form></TransferDialog>;
}
function TransferConfirmation({transfer,receive,onClose,onSaved}:{transfer:StaffTransfer;receive:boolean;onClose:()=>void;onSaved:()=>void}){
 const {profile}=useAccount(),[busy,setBusy]=useState(false),[error,setError]=useState(''),lock=useRef(false);
 return <TransferDialog title={receive?'Confirm cash receipt':'Cancel cash handover'} busy={busy} onClose={onClose}><p className="staff-transfer-confirm-amount">PKR {money(transfer.amount)}</p><p>{transfer.senderName} → {transfer.recipientName}</p>{!!transfer.walletAmount&&<p>Cash PKR {money(transfer.amount-transfer.walletAmount)} · Wallet PKR {money(transfer.walletAmount)}</p>}<p className="input-hint">{receive?'Confirm after receiving the amounts shown. Your name and receipt time will be recorded.':'This pending handover will be cancelled.'}</p>{error&&<p className="alert" role="alert">{error}</p>}<button className="primary full" disabled={busy} onClick={async()=>{
  if(lock.current)return;setError('');if(!navigator.onLine){setError('Connect before confirming.');return;}lock.current=true;setBusy(true);
  try{await writeStaffTransfer(db,profile,transfer.id,transfer,receive?'receive':'cancel');onSaved();}catch(e){lock.current=false;setBusy(false);setError(failure(e));}
 }}>{busy?'Saving…':receive?'Confirm receipt':'Confirm cancellation'}</button></TransferDialog>;
}
type TransferEvent={id:string;action:string;actorName:string;reason:string;createdAt:unknown;before:Partial<StaffTransfer>;after:StaffTransfer};
function TransferHistory({transfer,onClose}:{transfer:StaffTransfer;onClose:()=>void}){
 const {scope}=useAccount(),[events,setEvents]=useState<TransferEvent[]>([]),[loaded,setLoaded]=useState(false),[error,setError]=useState('');
 useEffect(()=>{let active=true;const key='staff-transfer-events:'+transfer.id;void(async()=>{
  const cached=await readArchiveCache<TransferEvent[]>(scope,key).catch(()=>undefined);if(active&&cached){setEvents(cached);setLoaded(true);}
  try{const rows=await readAllPages('staffTransferEvents',[where('transferId','==',transfer.id)],()=>active),values=rows.map(d=>({...d.data(),id:d.id}) as TransferEvent);if(active){setEvents(values);setLoaded(true);}void saveArchiveCache(scope,key,values).catch(()=>{});}catch(e){if(active)setError(failure(e));}
 })();return()=>{active=false;};},[scope,transfer.id]);
 return <TransferDialog title="Handover history" onClose={onClose}>{error&&<p className="alert" role="alert">{error}</p>}{!loaded&&!error&&<p className="quiet">Loading history…</p>}<div className="staff-transfer-events">{events.map(event=><article key={event.id}><strong>{({submitted:'Submitted',received:'Receipt confirmed',edited:'Edited',corrected:'Admin correction',cancelled:'Cancelled'} as Record<string,string>)[event.action]} · {event.actorName}</strong><small>{time(event.createdAt)}</small><p>PKR {money(event.after.amount)} · {event.after.date} · {event.after.recipientName}</p>{event.before.amount!==undefined&&event.before.amount!==event.after.amount&&<p>Amount changed from PKR {money(event.before.amount)}</p>}{event.before.date&&event.before.date!==event.after.date&&<p>Date changed from {event.before.date}</p>}{event.before.recipientId&&event.before.recipientId!==event.after.recipientId&&<p>Recipient changed from {event.before.recipientName}</p>}{event.after.note&&<p>{event.after.note}</p>}{event.reason&&<p>{event.reason}</p>}</article>)}</div></TransferDialog>;
}

export function WalletDeposit({row,onClose,onSaved}:{row:StaffTransfer;onClose:()=>void;onSaved:()=>void}){
 const {profile}=useAccount();
 const [account,setAccount]=useState<NonNullable<StaffTransfer['walletDeposit']>>(row.walletRequestedAccount??'muhammad-easypaisa');
 const [date,setDate]=useState(today()),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const lock=useRef(false);
 return <TransferDialog title="Confirm wallet deposit" busy={busy} onClose={onClose}>
  <p>Confirm after PKR {money(row.walletAmount!)} from {row.recipientName} arrives in the company account.</p>
  <form onSubmit={async e=>{
   e.preventDefault();if(lock.current)return;
   lock.current=true;setBusy(true);setError('');
   try{
    const fields=new FormData(e.currentTarget);
    const reject=(e.nativeEvent as SubmitEvent).submitter?.getAttribute('value')==='reject';
    if(reject){
     if(!window.confirm('Reject only if no money arrived. Return this amount to the staff wallet?')){lock.current=false;setBusy(false);return;}
     await updateDoc(doc(db,'staffCashTransfers',row.id),{walletRequestedAccount:null,walletRejectedAt:serverTimestamp()});
    }else await confirmWalletDeposit(db,profile.uid,row,account,{date,reference:String(fields.get('reference')),amount:parseAmount(String(fields.get('amount')))});
    onSaved();
   }
   catch(e){setError(failure(e));lock.current=false;setBusy(false);}
  }}>
   <label>Company account<select value={account} onChange={e=>setAccount(e.target.value as typeof account)}>
    {CASH_ACCOUNTS.filter(a=>a.id.startsWith('albaraka')||a.id==='muhammad-easypaisa').map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
   </select></label>
   <label>Deposit date<input required type="date" value={date} max={today()} onChange={e=>setDate(e.target.value)}/></label>
   {error&&<p className="alert" role="alert">{error}</p>}
   <label>Amount received (PKR)<input name="amount" inputMode="decimal" required/></label>
   <label>Payment reference<input name="reference" maxLength={100} required/></label>
   {row.walletRequestedAccount&&<button type="submit" className="secondary" value="reject" formNoValidate disabled={busy}>Reject transfer</button>}
   <button className="primary full" disabled={busy}>{busy?'Confirming…':'Confirm deposit'}</button>
  </form>
 </TransferDialog>;
}
