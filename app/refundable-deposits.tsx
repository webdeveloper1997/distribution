'use client';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {createPortal} from 'react-dom';
import {ArrowDownLeft,Plus,Wallet,X} from 'lucide-react';
import {collection,onSnapshot,query,where} from '@/lib/firestore';
import {db} from '@/lib/firebase';
import {CASH_ACCOUNTS,cashAccountId,cashAccountName} from '@/lib/cash-accounts';
import {money,parseAmount,today,type Retailer} from '@/lib/ledger';
import {payRefundableDeposit,receiveDepositRefund,type RefundableDeposit} from '@/lib/refundable-deposits';
import {useAccount} from './auth-gate';
import {useTagDialog} from './tag-chooser';

export default function RefundableDeposits({customer,canPay}:{customer:Retailer;canPay:boolean}){
 const {scope}=useAccount();
 const [rows,setRows]=useState<RefundableDeposit[]>();
 const [action,setAction]=useState<RefundableDeposit|'pay'|null>(null);
 const [error,setError]=useState('');
 useEffect(()=>onSnapshot(query(collection(db,'refundableDeposits'),where('customerId','==',customer.id)),snapshot=>{
  setRows(snapshot.docs.map(d=>({...d.data(),id:d.id} as RefundableDeposit)).sort((a,b)=>b.date.localeCompare(a.date)));
  setError('');
 },()=>setError('Could not load refundable deposits.')),[customer.id,scope]);
 if(!canPay&&!rows?.length)return null;
 const outstanding=rows?.reduce((total,row)=>total+row.remaining,0);
 return <section className="refundable-deposits" aria-label="Refundable deposits">
  <header><span className="refund-icon"><Wallet size={19} aria-hidden="true"/></span>
   <div><h3>Refundable deposits</h3><p>{outstanding===undefined?'Waiting to load':outstanding?'Rs '+money(outstanding)+' awaiting refund':'No refund outstanding'}</p></div></header>
  {error&&<p className="alert" role="alert">{error}</p>}
  {rows?.map(row=><article key={row.id}>
   <div><strong>{row.description}</strong><small>{row.date} · {cashAccountName(row.account)} · Rs {money(row.amount)} paid</small>
    {row.lastRefundDate&&<small>Last refund · {row.lastRefundDate}</small>}</div>
   <b>{row.remaining?'Rs '+money(row.remaining)+' due':'Refunded'}</b>
   {row.remaining>0&&<button type="button" className="secondary" onClick={()=>setAction(row)}><ArrowDownLeft size={16}/> Record refund</button>}
  </article>)}
  {canPay&&<button type="button" className="secondary" onClick={()=>setAction('pay')}><Plus size={16}/> Record refundable payment</button>}
  {action&&createPortal(<DepositDialog customer={customer} deposit={action==='pay'?null:action} onClose={()=>setAction(null)}/>,document.body)}
 </section>;
}
function DepositDialog({customer,deposit,onClose}:{customer:Retailer;deposit:RefundableDeposit|null;onClose:()=>void}){
 const {profile}=useAccount(),panel=useRef<HTMLElement>(null),saving=useRef(false);
 const [id]=useState(()=>crypto.randomUUID());
 const [description,setDescription]=useState(''),[amount,setAmount]=useState(deposit?String(deposit.remaining/100):'');
 const [date,setDate]=useState(today),[account,setAccount]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const close=()=>{if(!saving.current)onClose();};
 useTagDialog(panel,close);
 async function save(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(saving.current)return;
  saving.current=true;setBusy(true);setError('');
  try{
   if(!cashAccountId(account))throw Error('Choose the cash or bank account.');
   const payment={id,amount:parseAmount(amount),date,account};
   if(deposit)await receiveDepositRefund(db,profile.uid,deposit,payment);
   else await payRefundableDeposit(db,profile.uid,customer.id,payment,description);
   onClose();
  }catch(e){setError(e instanceof Error?e.message:'Could not save. Try again.');}
  finally{saving.current=false;setBusy(false);}
 }
 const title=deposit?'Record refund':'Record refundable payment';
 return <div className="tag-dialog-backdrop account-tools-backdrop" onClick={close}>
  <section ref={panel} className="tag-dialog refundable-dialog" role="dialog" aria-modal="true" aria-label={title} onClick={e=>e.stopPropagation()}>
   <div className="form-heading"><h2>{title}</h2><button type="button" className="icon-button" aria-label="Close refundable deposit form" disabled={busy} onClick={close}><X size={20}/></button></div>
   <p>{customer.name}{deposit?' · '+deposit.description:''}</p>
   <form onSubmit={save}>
    <fieldset disabled={busy}>
     {!deposit&&<label>Description<input required maxLength={200} placeholder="Refundable registration fee" value={description} onChange={e=>setDescription(e.target.value)}/></label>}
     <label>Amount (PKR)<input required inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
     <label>Date<input required type="date" value={date} min={deposit?.lastRefundDate??deposit?.date} max={today()} onChange={e=>setDate(e.target.value)}/></label>
     <label>{deposit?'Received into':'Paid from'}<select required value={account} onChange={e=>setAccount(e.target.value)}>
      <option value="">Choose account</option>{CASH_ACCOUNTS.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
     </select></label>
     <p className="input-hint">{deposit?'The amount received reduces the refundable deposit.':'This records money out and a refundable asset, separate from sales and expenses.'}</p>
     {error&&<p className="alert" role="alert">{error}</p>}
     <button className="primary full" disabled={busy}>{busy?'Saving…':deposit?'Save refund':'Save refundable payment'}</button>
    </fieldset>
   </form>
  </section>
 </div>;
}
