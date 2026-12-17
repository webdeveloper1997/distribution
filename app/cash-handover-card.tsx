import type {ReactNode} from 'react';
import {money} from '@/lib/ledger';

export default function CashHandoverCard({name,context,amount,status,tone='pending',details,actions,handoverId}:{
 name:string;context:string;amount:number;status:string;tone?:'pending'|'received'|'cancelled';
 handoverId?:string;details?:ReactNode;actions?:ReactNode;
}){
 return <article className={'cash-handover-card '+tone} data-handover-id={handoverId} aria-label={name+' · '+status}>
  <header className="cash-handover-heading">
   <div><h3>{name}</h3><p>{context}</p></div>
   <span className={'staff-transfer-status '+tone}>{status}</span>
  </header>
  <div className="cash-handover-amount"><small>PKR</small> {money(amount)}</div>
  {details&&<div className="cash-handover-details">{details}</div>}
  {actions&&<footer className="staff-transfer-actions">{actions}</footer>}
 </article>;
}
