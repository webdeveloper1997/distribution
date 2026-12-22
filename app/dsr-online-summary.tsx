'use client';
import {useState} from 'react';
import {Building2,ChevronRight} from 'lucide-react';
import {cashAccountName} from '@/lib/cash-accounts';
import {onlineDSRReceipts,retailerDSREntries} from '@/lib/settlement';
import {money,type Entry,type Retailer} from '@/lib/ledger';
import {useAccount} from './auth-gate';
import OnlineReceiptDetails from './dsr-online-receipts';
export default function DSROnlineSummary({entries,directory}:{entries:Entry[];directory:ReadonlyMap<string,Retailer>}){
 const {profile}=useAccount(),[selected,setSelected]=useState<string|null>(null),scoped=retailerDSREntries(entries,directory),ids=[...new Set(['albaraka-ct','muhammad-easypaisa','col-abdul-waheed-easypaisa',...scoped.filter(e=>e.status!=='cancelled'&&['recovery','cash-sale'].includes(e.type)&&e.paymentAccount&&e.paymentAccount!=='cash').map(e=>e.paymentAccount!)])];
 return <section className="dsr-online-summary" aria-label="Online receipts summary"><h3><Building2 size={19}/>Online receipts</h3>{ids.map(id=>{const rows=onlineDSRReceipts(scoped,id),total=rows.reduce((n,e)=>n+e.amount,0),own=rows.filter(e=>e.createdBy===profile.uid).reduce((n,e)=>n+e.amount,0),pending=rows.some(e=>e.status==='pending');return <button className="dsr-online-summary-card" key={id} aria-label={'View '+cashAccountName(id)+' receipts'} onClick={()=>setSelected(id)}><span><strong>{cashAccountName(id)}</strong><small>{rows.length} {rows.length===1?'receipt':'receipts'} · All staff</small><small>{profile.name??'You'} · Rs {money(own)}</small></span><span><b className={pending?'pending-balance':'verified-balance'}>Rs {money(total)}</b><ChevronRight size={17}/></span></button>;})}{selected&&<OnlineReceiptDetails key={selected} account={selected} entries={scoped} directory={directory} onClose={()=>setSelected(null)}/>}</section>;
}
