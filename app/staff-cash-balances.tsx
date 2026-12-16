'use client';
import {usePreview} from './transaction-approvals';
import {Wallet} from 'lucide-react';
import {useAccount} from './auth-gate';
import {hasAdminPermissions} from '@/lib/account-access';
import {useStaffDirectory} from '@/lib/use-staff-directory';
import {useStaffCashBalances} from '@/lib/use-staff-cash-balances';
import {staffCashSummary} from '@/lib/staff-cash-summary';
import {money,type Entry} from '@/lib/ledger';
import {isLegacyStaffCash} from '@/lib/staff-cash-effects';
export default function StaffCashBalances({entries=[],entriesLoaded=true}:{entries?:Entry[];entriesLoaded?:boolean}={}){
 const preview=usePreview();const {scope,profile}=useAccount(),data=useStaffCashBalances(scope,profile.role),staff=useStaffDirectory(scope);if(!hasAdminPermissions(profile.role))return null;
 const complete=data.loaded&&entriesLoaded;
 const people=staff.filter(s=>['salesman','zic-salesperson'].includes(s.role)&&(s.active!==false||data.wallets.some(w=>w.id===s.uid&&(w.balance||w.pending))));
 return <section className="staff-cash-balances" aria-label="Cash held by staff"><div className="section-line"><h2><Wallet size={19}/>Cash held by staff</h2><small>{data.ready?'Synced':data.loaded?'Saved':'Loading…'}</small></div><p className="input-hint">All dates. Remaining after recorded cash handovers and expenses.</p>{data.error&&<p className="alert" role="alert">{data.error}<button className="text-button" onClick={data.retry}>Retry</button></p>}<div className="staff-cash-grid">{people.map(person=>{const outgoing=preview.outgoing.get(person.uid)??0,value=staffCashSummary(data.wallets.find(w=>w.id===person.uid),[...data.expenses,...preview.expenses],person.uid,entries.filter(e=>isLegacyStaffCash(e)&&e.createdBy===person.uid).reduce((n,e)=>n+e.amount,0));return <article className="staff-cash-card" key={person.uid}><h3>{person.name}</h3><span>{value.remaining-outgoing<0?'Company owes staff':'Cash still with staff'}</span><strong className={value.pending||outgoing?'pending-balance':'verified-balance'}>{complete?'Rs '+money(Math.abs(value.remaining-outgoing)):'—'}</strong>{!!outgoing&&<small className="pending-balance">Handover pending · Rs {money(outgoing)}</small>}{value.pending&&<small className="pending-notice">Includes pending verification</small>}<dl><div><dt>Confirmed remainder</dt><dd>{complete?'Rs '+money(value.confirmed):'—'}</dd></div>{!!value.pendingCollections&&<div><dt>Pending collections</dt><dd>Rs {money(value.pendingCollections)}</dd></div>}{!!value.pendingExpenses&&<div><dt>Pending expenses</dt><dd>− Rs {money(value.pendingExpenses)}</dd></div>}</dl></article>;})}</div>{data.loaded&&!people.length&&<p className="quiet">No salesperson accounts to show.</p>}</section>;
}
