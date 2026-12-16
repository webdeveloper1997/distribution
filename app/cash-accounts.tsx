'use client';
import {usePreview} from './transaction-approvals';
import {enqueue} from '@/lib/approval-writes';
import Financing from './financing';
import DirectCashDialog from './direct-cash-dialog';
import StaffCashBalances from './staff-cash-balances';
import {lockBodyScroll} from '@/lib/body-scroll-lock';
import {hasAdminPermissions} from '@/lib/account-access';

import {useEffect,useRef,useState,type ReactNode} from 'react';
import {ArrowLeftRight,ArrowRight,Banknote,CheckCircle2,ChevronDown,ChevronRight,Info,Landmark,RefreshCw,Smartphone,Wallet,WifiOff,X} from 'lucide-react';
import {useAppNavigation} from './app-navigation';
import {collection,onSnapshot} from '@/lib/firestore';
import {db,requireUserId} from '@/lib/firebase';
import {CASH_ACCOUNTS,cashAccountName,cashAccountId,type CashAccount,type CashAccountId} from '@/lib/cash-accounts';
import {setOpeningCash,transferCash} from '@/lib/cash-account-writes';
import {money,parseAmount,today,type Entry,type Retailer} from '@/lib/ledger';
import {useAccount} from './auth-gate';
import {AccountNumber} from './payment-details';
import CashAccountHistory from './cash-account-history';
export default function CashAccounts({entries,entriesLoaded,retailers}:{entries:Entry[];entriesLoaded:boolean;retailers:ReadonlyMap<string,Retailer>}){
 const preview=usePreview();const {profile}=useAccount();const [section,setSection]=useState<'accounts'|'financing'>('accounts');
 const {screen,navigate,back}=useAppNavigation();
 const currentScreen=useRef(screen);currentScreen.current=screen;
 const mounted=useRef(true);useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 const [accounts,setAccounts]=useState<CashAccount[]>([]),[ready,setReady]=useState(false),[loaded,setLoaded]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[attempt,setAttempt]=useState(0);
 const [from,setFrom]=useState<CashAccountId>('cash'),[to,setTo]=useState<CashAccountId>('muhammad-easypaisa'),[amount,setAmount]=useState(''),[note,setNote]=useState(''),[busy,setBusy]=useState(false),[opening,setOpening]=useState<CashAccountId|null>(null),[openingAmount,setOpeningAmount]=useState('');
 const transferId=useRef(''),openingId=useRef('');
 const [transferDate,setTransferDate]=useState(today);
 useEffect(()=>{if(!hasAdminPermissions(profile.role))return;setError('');setReady(false);return onSnapshot(collection(db,'cashAccounts'),{includeMetadataChanges:true},snapshot=>{setAccounts(snapshot.docs.map(doc=>({...doc.data(),id:doc.id}) as CashAccount));setReady(!snapshot.metadata.fromCache&&!snapshot.metadata.hasPendingWrites);setLoaded(true);setError('');},()=>{setReady(false);setError('Could not load account balances. Reconnect and retry.');});},[profile.role,attempt]);
 if(!hasAdminPermissions(profile.role))return null;
 const shown=CASH_ACCOUNTS.map(account=>({...account,...accounts.find(row=>row.id===account.id),pending:(accounts.find(row=>row.id===account.id)?.pending??0)+(preview.cash.get(account.id)??0)}));
 const total=shown.reduce((sum,account)=>sum+(account.balance??0),0),pending=shown.reduce((sum,account)=>sum+(account.pending??0),0);
 const sourceBalance=shown.find(account=>account.id===from)?.balance??0;
 function connected(){if(!navigator.onLine||!ready)throw Error('Connect and wait for balances to sync before moving money.');}
 async function transfer(event:React.FormEvent){event.preventDefault();if(busy)return;setError('');setNotice('');try{connected();const cents=parseAmount(amount);if(cents>sourceBalance)throw Error('Insufficient confirmed funds.');transferId.current||=crypto.randomUUID();setBusy(true);if(profile.role==='accountant')await enqueue(db,profile.uid,{kind:'transfer',id:transferId.current,from,to,amount:cents,note,date:transferDate});else await transferCash(db,requireUserId(),{id:transferId.current,from,to,amount:cents,note,date:transferDate});transferId.current='';setAmount('');setNote('');setTransferDate(today());setNotice(profile.role==='accountant'?'Transfer pending approval.':'Transfer recorded.');if(mounted.current&&currentScreen.current.cashTransferOpen)back();}catch(error){setError(error instanceof Error?error.message:'Could not transfer money.');}finally{setBusy(false);}}
 async function saveOpening(event:React.FormEvent){event.preventDefault();if(busy||!opening)return;setError('');setNotice('');try{connected();const cents=/^0(?:\.0{1,2})?$/.test(openingAmount.trim())?0:parseAmount(openingAmount);openingId.current||=crypto.randomUUID();setBusy(true);await setOpeningCash(db,requireUserId(),{id:openingId.current,account:opening,amount:cents});openingId.current='';setOpening(null);setOpeningAmount('');setNotice('Opening balance recorded.');}catch(error){setError(error instanceof Error?error.message:'Could not set opening balance.');}finally{setBusy(false);}}
 const tabs=<div className="finance-tabs" role="tablist" aria-label="Cash and financing"><button role="tab" aria-selected={section==='accounts'} onClick={()=>setSection('accounts')}>Cash and accounts</button><button role="tab" aria-selected={section==='financing'} onClick={()=>setSection('financing')}>Albaraka financing</button></div>;
 if(section==='financing')return <section className="cash-accounts">{tabs}<Financing group="bank"/></section>;
 return <section className="cash-accounts">{tabs}
  {error&&!screen.cashTransferOpen&&<div className="cash-feedback cash-feedback-error" role="alert"><Info size={18}/><span>{error}</span><button className="text-button" onClick={()=>setAttempt(value=>value+1)}>Retry</button></div>}
  {notice&&<div className="cash-feedback cash-feedback-success" role="status"><CheckCircle2 size={18}/><span>{notice}</span></div>}
  <section className="cash-overview" aria-label="Total account balance">
   <div className="cash-overview-top"><span className="cash-overview-label"><Wallet size={17}/>Total balance</span><span className={`cash-sync-badge${ready?' is-synced':''}`}><i/>{!loaded?'Loading':ready?'Synced':'Saved'}</span></div>
   <div className="cash-overview-main"><div className={`cash-overview-amount ${pending||shown.some(a=>preview.cash.has(a.id))?'pending-balance':'verified-balance'}${total<0?' is-negative':''}`}><small>Rs</small><strong>{loaded?money(total+pending):'—'}</strong></div><button className="cash-transfer-trigger" disabled={busy||!ready} aria-haspopup="dialog" onClick={()=>{setError('');setNotice('');navigate({cashTransferOpen:true});}}><ArrowLeftRight size={18}/>Record transfer</button></div>
   <div className="cash-overview-footer"><span>{CASH_ACCOUNTS.length} accounts</span>{pending>0&&<span className="cash-total-pending">Rs {money(pending)} pending verification</span>}</div>
  </section>
  {loaded&&!ready&&<p className="cash-offline-notice"><WifiOff size={15}/>Saved balances. Reconnect to record transfers.</p>}
  <div className="cash-account-grid">{shown.map(account=>{const Icon=account.id==='cash'?Banknote:account.id==='petty-cash'?Wallet:account.id==='muhammad-easypaisa'?Smartphone:Landmark;return <article key={account.id} className={`cash-account-card cash-account-${account.id}`}>
   <button type="button" className="cash-account-open" aria-label={`View ${account.name} transaction history${loaded?`, balance including pending Rs ${money((account.balance??0)+(account.pending??0))}`:''}${account.pending?`, pending Rs ${money(account.pending)}`:''}`} aria-haspopup="dialog" onClick={()=>navigate({cashHistoryAccount:account.id,cashTransferOpen:false})}><span className="cash-account-top"><span className="cash-account-icon"><Icon size={21}/></span><span className="cash-account-type">{account.id==='cash'?'Cash on hand':account.id==='petty-cash'?'Petty cash fund':'Online account'}<ChevronRight size={14}/></span></span>
   <span className="cash-account-name">{account.name}</span><span className={`cash-card-amount ${account.pending||preview.cash.has(account.id)?'pending-balance':'verified-balance'}${(account.balance??0)<0?' is-negative':''}`}><small>Rs</small><strong>{loaded?money((account.balance??0)+(account.pending??0)):'—'}</strong></span><AccountNumber id={account.id}/>
   {!!account.pending&&<span className="cash-card-pending"><i/>Rs {money(account.pending)} pending</span>}</button>
   <div className="cash-direct-actions"><button className="secondary small" disabled={busy||!ready} onClick={()=>navigate({cashDirect:{account:account.id,kind:'deposit'}})}>+ Add money</button><button className="secondary small" disabled={busy||!ready} onClick={()=>navigate({cashDirect:{account:account.id,kind:'withdrawal'}})}>− Withdraw</button></div>
   {profile.role==='admin'&&loaded&&!account.openingSet&&<button className="cash-opening-trigger" disabled={busy||!ready} onClick={()=>{setOpening(account.id);setOpeningAmount('');}}>Set opening balance<ArrowRight size={14}/></button>}
   {opening===account.id&&<form className="cash-opening-form" onSubmit={saveOpening}><label>Opening balance (Rs)<input inputMode="decimal" required value={openingAmount} disabled={busy} onChange={event=>setOpeningAmount(event.target.value)}/></label><p className="input-hint">Starting funds before recorded payments. This amount can be set once.</p><div className="cash-opening-actions"><button className="primary small" disabled={busy||!ready}>Save opening</button><button type="button" className="text-button" disabled={busy} onClick={()=>setOpening(null)}>Cancel</button></div></form>}
  </article>;})}</div>
  {screen.cashDirect&&cashAccountId(screen.cashDirect.account)&&<DirectCashDialog key={screen.cashDirect.account+screen.cashDirect.kind} account={screen.cashDirect.account} kind={screen.cashDirect.kind} balance={accounts.find(a=>a.id===screen.cashDirect!.account)?.balance??0} ready={ready} onClose={back} onSaved={()=>{if(!mounted.current)return;setNotice(profile.role==='accountant'?'Pending admin approval.':'Money '+(screen.cashDirect?.kind==='deposit'?'added.':'withdrawn.'));if(currentScreen.current.cashDirect)back();}}/>}
  <StaffCashBalances entries={entries} entriesLoaded={entriesLoaded}/>
  <details className="cash-balance-info"><summary><Info size={15}/>About these balances<ChevronDown size={14}/></summary><p>Displayed balances include pending transactions in red. Verified amounts are green. Transfers use confirmed funds only. Earlier unassigned receipts are excluded.</p></details>
  {cashAccountId(screen.cashHistoryAccount)&&<CashAccountHistory key={screen.cashHistoryAccount} id={screen.cashHistoryAccount} account={accounts.find(account=>account.id===screen.cashHistoryAccount)} balancesLoaded={loaded} balancesReady={ready} entries={entries} entriesLoaded={entriesLoaded} retailers={retailers} onClose={back}/>}
  {screen.cashTransferOpen&&<CashTransferDialog busy={busy} onClose={()=>{if(!busy)back();}}><form className="cash-transfer-form" onSubmit={transfer}>
   {error&&<div className="cash-feedback cash-feedback-error" role="alert"><Info size={17}/><span>{error}</span></div>}
   {!ready&&<p className="cash-offline-notice"><WifiOff size={15}/>Reconnect and wait for balances to sync.</p>}
   <label>Transfer date<input aria-label="Transfer date" type="date" required max={today()} value={transferDate} disabled={busy} onChange={event=>setTransferDate(event.target.value)}/></label>
   <div className="cash-transfer-route"><label>From<select value={from} disabled={busy} onChange={event=>{if(!cashAccountId(event.target.value))return;const value=event.target.value;setFrom(value);if(to===value)setTo(CASH_ACCOUNTS.find(account=>account.id!==value)!.id);}}>{CASH_ACCOUNTS.map(account=><option key={account.id} value={account.id}>{account.name}</option>)}</select><AccountNumber id={from}/></label><span className="cash-route-arrow" aria-hidden="true"><ArrowRight size={18}/></span><label>To<select value={to} disabled={busy} onChange={event=>{if(cashAccountId(event.target.value))setTo(event.target.value);}}>{CASH_ACCOUNTS.filter(account=>account.id!==from).map(account=><option key={account.id} value={account.id}>{account.name}</option>)}</select><AccountNumber id={to}/></label></div>
   <p className="cash-transfer-available">Confirmed in {cashAccountName(from)}<strong>Rs {money(sourceBalance)}</strong></p>
   <label>Amount<div className="cash-amount-input"><span aria-hidden="true">Rs</span><input required aria-label="Transfer amount in rupees" inputMode="decimal" placeholder="0.00" value={amount} disabled={busy} onChange={event=>setAmount(event.target.value)}/></div></label>
   <label><span>Note <small className="cash-optional">optional</small></span><input placeholder="e.g. Cash deposited in bank" maxLength={1000} value={note} disabled={busy} onChange={event=>setNote(event.target.value)}/></label>
   <p className="cash-transfer-help"><Info size={15}/>Record a completed cash or bank transfer.</p><button className="primary full cash-transfer-submit" disabled={busy||!ready}>{busy?<RefreshCw size={17} className="spin"/>:<ArrowLeftRight size={17}/>} {busy?'Recording…':'Record transfer'}</button>
  </form></CashTransferDialog>}
 </section>;
}
function CashTransferDialog({children,busy,onClose}:{children:ReactNode;busy:boolean;onClose:()=>void}){
 const panel=useRef<HTMLElement>(null),close=useRef(onClose),saving=useRef(busy);close.current=onClose;saving.current=busy;
 useEffect(()=>{const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;const unlockScroll=lockBodyScroll();panel.current?.querySelector<HTMLSelectElement>('select')?.focus();
  const key=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();if(!saving.current)close.current();return;}if(event.key!=='Tab')return;event.stopPropagation();const items=panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled)');if(!items?.length)return;const first=items[0],last=items[items.length-1];if(!panel.current?.contains(document.activeElement)){event.preventDefault();first.focus();}else if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}};
  document.addEventListener('keydown',key,true);return()=>{document.removeEventListener('keydown',key,true);unlockScroll();if(previous?.isConnected)previous.focus();};
 },[]);
 return <div className="cash-transfer-backdrop" onClick={()=>{if(!busy)onClose();}}><section className="cash-transfer-dialog" role="dialog" aria-modal="true" aria-labelledby="cash-transfer-title" ref={panel} onClick={event=>event.stopPropagation()}><header className="cash-dialog-heading"><span className="cash-dialog-icon"><ArrowLeftRight size={21}/></span><div><h2 id="cash-transfer-title">Record transfer</h2><p>Confirmed funds only</p></div><button className="icon-button" aria-label="Close transfer" disabled={busy} onClick={onClose}><X size={21}/></button></header>{children}</section></div>;
}
