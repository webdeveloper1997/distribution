import {money} from '@/lib/ledger';
import type {RunningBalance as Balance} from '@/lib/retailer-running-balance';
export default function RunningBalance({value,bank=false,saved=false}:{value?:Balance;bank?:boolean;saved?:boolean}){
 return <div className="entry-running-balance"><span>{bank?'Balance after posting':'Balance after'}{saved?' · Saved':''}</span><strong className={value?.pending?'pending-balance':'verified-balance'}>{value?'PKR '+money(bank?value.balance:Math.abs(value.balance)):'—'}{value&&!bank&&value.balance<0&&<small> advance</small>}</strong></div>;
}
