'use client';
import {usePreview} from './transaction-approvals';
import {hasAdminPermissions} from '@/lib/account-access';

import {useEffect,useRef,useState} from 'react';
import {ArrowDownLeft,ArrowUpRight,ChevronDown,RefreshCw,Wallet,X} from 'lucide-react';
import type {QueryDocumentSnapshot} from '@/lib/firestore';
import {db} from '@/lib/firebase';
import {cashAccountName,type CashAccount,type CashAccountId,type CashMovement} from '@/lib/cash-accounts';
import RunningBalance from './running-balance';
import ShareLedger from './share-ledger';
import {cashHistoryEvents,cashRunningBalances,cashMovementEffect} from '@/lib/cash-history';
import {CASH_HISTORY_PAGE_SIZE,readCashHistoryPage} from '@/lib/cash-history-page';
import {money,type Entry,type Retailer} from '@/lib/ledger';
import {AccountNumber} from './payment-details';
import EntryAttribution from './entry-attribution';
import {useTagDialog} from './tag-chooser';
import {useAccount} from './auth-gate';
function historyDate(value:string){const date=new Date(value+'T12:00:00+05:00');return Number.isFinite(date.getTime())?new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Karachi',day:'numeric',month:'short',year:'numeric'}).format(date):value;}
export default function CashAccountHistory({id,account,balancesLoaded,balancesReady,entries,entriesLoaded,retailers,onClose}:{id:CashAccountId;account?:CashAccount;balancesLoaded:boolean;balancesReady:boolean;entries:Entry[];entriesLoaded:boolean;retailers:ReadonlyMap<string,Retailer>;onClose:()=>void}){
 const preview=usePreview(),pendingTotal=(account?.pending??0)+(preview.cash.get(id)??0);
 const {profile}=useAccount(),panel=useRef<HTMLElement>(null);
 useTagDialog(panel,onClose);
 const [rows,setRows]=useState<CashMovement[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[more,setMore]=useState(false),[displayLimit,setDisplayLimit]=useState(CASH_HISTORY_PAGE_SIZE),[attempt,setAttempt]=useState(0),[cached,setCached]=useState(false);
 const cursor=useRef<QueryDocumentSnapshot|null>(null),active=useRef(false),generation=useRef(0),inFlight=useRef(false);
 useEffect(()=>{if(!hasAdminPermissions(profile.role))return;active.current=true;const token=++generation.current;inFlight.current=true;setLoading(true);setError('');setRows([]);setMore(false);setDisplayLimit(CASH_HISTORY_PAGE_SIZE);cursor.current=null;
  void readCashHistoryPage(db,id).then(page=>{if(!active.current||token!==generation.current)return;setRows(page.rows);cursor.current=page.cursor;setMore(page.hasMore);setCached(page.fromCache);}).catch(()=>{if(active.current&&token===generation.current)setError('Could not load account history. Reconnect and retry.');}).finally(()=>{if(active.current&&token===generation.current){setLoading(false);inFlight.current=false;}});
  return()=>{active.current=false;};
 },[id,profile.role,attempt,account?.balance,account?.pending]);
 if(!hasAdminPermissions(profile.role))return null;
 const events=cashHistoryEvents(id,rows,entries.filter(e=>e.status!=='pending'||e.createdRole!=='accountant'),more),running=cashRunningBalances(id,events,{balance:account?.balance??0,pending:account?.pending??0});
 async function loadMore(){if(inFlight.current||!entriesLoaded)return;const nextLimit=displayLimit+CASH_HISTORY_PAGE_SIZE;if(events.length>=nextLimit||!more){setDisplayLimit(nextLimit);return;}inFlight.current=true;setLoading(true);setError('');const token=generation.current;try{const page=await readCashHistoryPage(db,id,cursor.current);if(!active.current||token!==generation.current)return;setRows(current=>[...new Map([...current,...page.rows].map(row=>[row.id,row])).values()]);cursor.current=page.cursor;setMore(page.hasMore);setCached(page.fromCache);setDisplayLimit(nextLimit);}catch{if(active.current&&token===generation.current)setError('Could not load more account history.');}finally{if(active.current&&token===generation.current){setLoading(false);inFlight.current=false;}}}
 return <div className="tag-dialog-backdrop cash-account-history-backdrop" onClick={onClose}><section className="tag-dialog cash-account-history-dialog" role="dialog" aria-modal="true" aria-label={`${cashAccountName(id)} transaction history`} ref={panel} onClick={event=>event.stopPropagation()}>
  <header className="cash-account-history-heading"><div><h2>{cashAccountName(id)}</h2><p>Transaction history</p><AccountNumber id={id}/></div><div className="account-toolbar"><ShareLedger bank={id} directory={retailers}/><button className="icon-button" aria-label="Close account history" onClick={onClose}><X size={22}/></button></div></header>
  <div className="cash-account-history-balance"><span>Balance{balancesLoaded&&!balancesReady?' · Saved':''}</span><strong className={pendingTotal||preview.cash.has(id)?'pending-balance':'verified-balance'}>Rs {balancesLoaded?money((account?.balance??0)+pendingTotal):'—'}</strong>{!!pendingTotal&&<small>Rs {money(pendingTotal)} pending verification</small>}</div>
  <div className="cash-history-toolbar"><span>Receipts, money in/out and transfers</span><button className="icon-button" aria-label="Refresh account history" disabled={loading} onClick={()=>setAttempt(value=>value+1)}><RefreshCw size={17} className={loading?'spin':undefined}/></button></div>
  {cached&&<p className="cash-history-cache-note">Saved history · reconnect for the latest activity.</p>}
  {error&&<p className="cash-history-error" role="alert">{error}<button className="text-button" onClick={()=>setAttempt(value=>value+1)}>Retry</button></p>}
  <div className="cash-history-list">{preview.transfers.filter(t=>t.from===id||t.to===id).map(t=><article className="cash-movement pending-balance" key={t.id}><div><b>{t.from===id?'To '+cashAccountName(t.to):'From '+cashAccountName(t.from)} · {t.from===id?'−':'+'}Rs {money(t.amount)}</b><p>{t.date} · Pending approval</p>{t.note}</div></article>)}{events.slice(0,displayLimit).map(event=>{const receipt=event.receipt,movement=event.movement,record=receipt??movement!;const outgoing=movement?cashMovementEffect(id,movement)<0:false,cancelled=receipt?.status==='cancelled',pending=receipt?.status==='pending',amount=record.amount;return <article className={`cash-movement${cancelled?' cash-history-cancelled':''}`} key={event.key}><span className={`cash-movement-icon${movement?.kind==='opening'?' is-opening':''}`}>{movement?.kind==='opening'?<Wallet size={17}/>:outgoing?<ArrowUpRight size={17}/>:<ArrowDownLeft size={17}/>}</span><div className="cash-movement-body"><div className="cash-movement-top"><strong className="cash-movement-title">{receipt?<>{receipt.type==='recovery'?'Recovery':'Cash sale'}<span className="cash-movement-account">{retailers.get(receipt.retailerId)?.name??'Retailer'}</span></>:movement!.kind==='opening'?'Opening balance':movement!.kind==='deposit'?'Money added':movement!.kind==='withdrawal'?'Money withdrawn':movement!.kind==='sale-return'?'Sale return refund':movement!.kind==='vendor-payment'?'Vendor payment':movement!.kind==='expense'?(outgoing?'Expense':'Expense refund'):movement!.kind==='finance'?(outgoing?'Financing payment':'Financing received'):movement!.kind==='staff-handover'?'Staff cash received':movement!.kind==='staff-transfer'?(outgoing?'Cash handover correction':'Cash received from staff'):outgoing?`To ${cashAccountName(movement!.to)}`:`From ${cashAccountName(movement!.from)}`}</strong><b className={`cash-movement-amount ${pending?'pending-balance':cancelled?'':'verified-balance'}${outgoing?' is-outgoing':' is-incoming'}`}><small>Rs</small> {outgoing?'−':amount>0?'+':''}{money(amount)}</b></div><small className="cash-movement-meta">{historyDate(record.date)} · <EntryAttribution entry={record}/>{receipt?.updatedAt?' · Edited':''}</small>{pending&&<span className="pending-notice">Pending verification</span>}{cancelled&&<span className="entry-review-status">Cancelled</span>}{record.note&&movement?.kind!=='opening'&&<p className="cash-movement-note">{record.note}</p>}<RunningBalance bank saved={cached||!balancesReady} value={balancesLoaded&&entriesLoaded&&!loading&&!error?running.get(event.key):undefined}/></div></article>;})}</div>
  {(loading||!entriesLoaded)&&<div className="cash-history-empty" role="status"><RefreshCw size={21} className="spin"/><span>Loading activity…</span></div>}
  {!loading&&entriesLoaded&&!events.length&&!error&&<div className="cash-history-empty"><Wallet size={24}/><p>{cached?'No saved activity for this account.':'No activity for this account.'}</p></div>}
  {(more||events.length>displayLimit)&&<div className="cash-history-footer"><button className="secondary full" disabled={loading||!entriesLoaded} onClick={()=>void loadMore()}>Show more activity<ChevronDown size={16}/></button></div>}
 </section></div>;
}
