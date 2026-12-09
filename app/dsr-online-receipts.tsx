'use client';
import {useRef,useState} from 'react';
import {X,Building2} from 'lucide-react';
import {cashAccountName} from '@/lib/cash-accounts';
import {onlineDSRReceipts,retailerDSREntries} from '@/lib/settlement';
import {money,type Entry,type Retailer} from '@/lib/ledger';
import {canonicalRetailerId} from '@/lib/retailer-merge';
import {useStaffDirectory} from '@/lib/use-staff-directory';
import {entryAuthor} from '@/lib/staff-directory';
import {useAccount} from './auth-gate';
import {useTagDialog} from './tag-chooser';
export default function OnlineReceiptDetails({account,entries,directory,onClose}:{account:string;entries:Entry[];directory:ReadonlyMap<string,Retailer>;onClose:()=>void}){
 const {scope,profile}=useAccount(),staff=useStaffDirectory(scope),panel=useRef<HTMLElement>(null),[count,setCount]=useState(20),rows=onlineDSRReceipts(retailerDSREntries(entries,directory),account),total=rows.reduce((n,e)=>n+e.amount,0);useTagDialog(panel,onClose);
 return <div className="tag-dialog-backdrop" onClick={onClose}><section className="tag-dialog dsr-online-details" role="dialog" aria-modal="true" aria-label={cashAccountName(account)+' receipt details'} ref={panel} onClick={e=>e.stopPropagation()}><header className="tag-dialog-heading"><div><h2>{cashAccountName(account)}</h2><p>{rows.length} {rows.length===1?'receipt':'receipts'} · Rs {money(total)}</p></div><button className="icon-button" aria-label="Close receipt details" onClick={onClose}><X size={21}/></button></header><div className="dsr-online-detail-list">{rows.slice(0,count).map(entry=><article key={entry.id}><div><strong>{directory.get(canonicalRetailerId(entry.retailerId,directory))?.name??'Retailer'}</strong><b>Rs {money(entry.amount)}</b></div><p>{entry.type==='cash-sale'?'Cash sale':'Recovery'} · {entry.number??'Earlier entry'}</p><small>{entry.date} · By {entryAuthor(entry,staff,profile)}</small><span className={entry.status==='pending'?'pending-notice':'verified-balance'}>{entry.status==='pending'?'Pending confirmation':'Confirmed'}</span></article>)}{!rows.length&&<div className="dsr-step-empty"><Building2/>No retailer receipts in this account for this DSR.</div>}{rows.length>count&&<button className="secondary full" onClick={()=>setCount(n=>n+20)}>Show more receipts</button>}</div></section></div>;
}
