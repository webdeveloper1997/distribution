'use client';
import {AccountNumber} from './payment-details';
import {useState} from 'react';
import {CASH_ACCOUNTS,paymentAccountId,type PaymentAccountId} from '@/lib/cash-accounts';
export default function PaymentFields({value,onChange}:{value:PaymentAccountId|'';onChange:(value:PaymentAccountId|'')=>void}){
 const [online,setOnline]=useState(value!=='cash');
 return <fieldset className="payment-fields"><legend>Payment method</legend><div className="payment-method-choices"><button type="button" className={!online?'primary':'secondary'} aria-pressed={!online} onClick={()=>{setOnline(false);onChange('cash');}}>Cash</button><button type="button" className={online?'primary':'secondary'} aria-pressed={online} onClick={()=>{setOnline(true);if(value==='cash')onChange('');}}>Online</button></div>{online&&<label>Received in<select required value={value==='cash'?'':value} onChange={event=>onChange(paymentAccountId(event.target.value)&&event.target.value!=='albaraka-2'?event.target.value:'')}><option value="">Select account</option>{value==='albaraka-2'&&<option value="albaraka-2" disabled>Albaraka 2 (previously recorded)</option>}{CASH_ACCOUNTS.filter(account=>account.id!=='cash'&&account.id!=='albaraka-2'&&paymentAccountId(account.id)).map(account=><option key={account.id} value={account.id}>{account.name}</option>)}</select><AccountNumber id={value}/></label>}</fieldset>;
}
