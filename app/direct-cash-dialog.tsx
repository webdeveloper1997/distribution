'use client';
import {enqueue} from '@/lib/approval-writes';
import {useRef,useState} from 'react';
import {ArrowDownLeft,ArrowUpRight,X} from 'lucide-react';
import {doc,collection} from '@/lib/firestore';
import {db} from '@/lib/firebase';
import {cashAccountName,type CashAccountId} from '@/lib/cash-accounts';
import {recordDirectCash} from '@/lib/cash-account-writes';
import {money,parseAmount,today} from '@/lib/ledger';
import {hasAdminPermissions} from '@/lib/account-access';
import {useAccount} from './auth-gate';
import {useTagDialog} from './tag-chooser';
import {AccountNumber} from './payment-details';
export default function DirectCashDialog({account,kind,balance,ready,onClose,onSaved}:{account:CashAccountId;kind:'deposit'|'withdrawal';balance:number;ready:boolean;onClose:()=>void;onSaved:()=>void}){
 const {profile}=useAccount(),panel=useRef<HTMLElement>(null),lock=useRef(false),[id]=useState(()=>doc(collection(db,'cashMovements')).id),[date,setDate]=useState(today()),[amount,setAmount]=useState(''),[note,setNote]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useTagDialog(panel,()=>{if(!lock.current)onClose();});if(!hasAdminPermissions(profile.role))return null;
 const adding=kind==='deposit',title=adding?'Add money':'Withdraw money',Icon=adding?ArrowDownLeft:ArrowUpRight;
 return <div className="cash-transfer-backdrop" onClick={()=>{if(!lock.current)onClose();}}><section ref={panel} className="cash-transfer-dialog" role="dialog" aria-modal="true" aria-label={title} onClick={e=>e.stopPropagation()}><header className="cash-dialog-heading"><span className="cash-dialog-icon"><Icon size={21}/></span><div><h2>{title}</h2><p>{cashAccountName(account)}</p></div><button className="icon-button" disabled={busy} onClick={onClose} aria-label="Close money entry"><X size={21}/></button></header><form className="cash-transfer-form" onSubmit={async e=>{e.preventDefault();if(lock.current)return;setError('');try{if(!navigator.onLine||!ready)throw Error('Reconnect and wait for balances to sync.');const value=parseAmount(amount);lock.current=true;setBusy(true);if(profile.role==='accountant')await enqueue(db,profile.uid,{id,account,kind,amount:value,date,note});else await recordDirectCash(db,profile.uid,{id,account,kind,amount:value,date,note});onSaved();}catch(err){lock.current=false;setBusy(false);setError((err as Error).message);}}}><fieldset disabled={busy}><AccountNumber id={account}/><p className="cash-transfer-available">Confirmed balance<strong>Rs {money(balance)}</strong></p><label>Date<input type="date" required max={today()} value={date} onChange={e=>setDate(e.target.value)}/></label><label>Amount (Rs)<input aria-label="Money amount in rupees" inputMode="decimal" placeholder="0.00" required value={amount} onChange={e=>setAmount(e.target.value)}/></label><label>Reference (optional)<input maxLength={1000} value={note} onChange={e=>setNote(e.target.value)} placeholder={adding?'e.g. Additional funds':'e.g. Owner withdrawal'}/></label><p className="input-hint">{adding?'Money received from outside these five accounts.':'Money leaving these five accounts.'} For movement between your accounts, use Record transfer.</p>{error&&<p className="alert" role="alert">{error}</p>}<button className="primary full cash-transfer-submit" disabled={busy||!ready}><Icon size={18}/>{busy?'Recording…':title}</button></fieldset></form></section></div>;
}
