'use client';
import ApprovalProgress from './approval-progress';
import SaleReturnReview from './sale-return-review';
import {useEffect,useMemo,useRef,useState} from 'react';
import {ArrowLeft,ArrowRight,Building2,CalendarDays,Check,CheckCircle2,Receipt,Wallet} from 'lucide-react';
import {doc,onSnapshot} from '@/lib/firestore';
import {db} from '@/lib/firebase';
import {money,today,type Entry,type Retailer} from '@/lib/ledger';
import {cashAccountName} from '@/lib/cash-accounts';
import {cashToVerify} from '@/lib/dsr-cash-requests';
import {dsrStaffCash} from '@/lib/dsr-staff-cash';
import {onlineDSRReceipts,retailerDSREntries,settlementEntries,settlementTotals,reportMatches,cashRequestsMatch,type SettlementReport} from '@/lib/settlement';
import {approveEntries,approveDay,freshBalanceContext} from '@/lib/settlement-writes';
import {reviewEntry} from '@/lib/review-entry';
import {canonicalRetailerId} from '@/lib/retailer-merge';
import {validBusinessDate} from '@/lib/expenses';
import {useExpenses} from '@/lib/use-expenses';
import {useStaffDirectory} from '@/lib/use-staff-directory';
import {entryAuthor} from '@/lib/staff-directory';
import {makeDailyReport} from '@/lib/settlement-report';
import {dayCloseSignature} from '@/lib/dsr-day-close';
import {useDSRDayClose} from '@/lib/use-dsr-day-close';
import {useAccount} from './auth-gate';
import {useTagDialog} from './tag-chooser';
import {ExpensePanel} from './expenses';
import ApprovedDSR from './approved-dsr';
import {publishDSR,publishApprovedDay} from '@/lib/publish-dsr';
import OnlineReceiptDetails from './dsr-online-receipts';
import CashHandoverCard from './cash-handover-card';
import {WalletDeposit} from './staff-transfers';
import type {StaffTransfer} from '@/lib/staff-transfers';
import DSROnlineSummary from './dsr-online-summary';
type Props={entries:Entry[];directory:ReadonlyMap<string,Retailer>;ready:boolean;ledgerLoaded:boolean;initialDate?:string;ledgerStatus?:string;onRetryLedger?:()=>void;onEdit:(entry:Entry)=>void;onOpen:(id:string)=>void};
const steps=[{id:'date',label:'Choose date'},{id:'entries',label:'Review entries'},{id:'expenses',label:'Check expenses'},{id:'online',label:'Verify payments'}] as const;
type Step=typeof steps[number]['id']|'report';
const labels:Record<string,string>={'sale-return':'Sale return',sale:'Credit sale','cash-sale':'Cash sale',recovery:'Recovery',adjustment:'Adjustment','note-change':'Note change'};
export default function DSRSettlementWizard({entries,directory,ready,ledgerLoaded,initialDate,ledgerStatus,onRetryLedger,onEdit,onOpen}:Props){
 const [banks,setBanks]=useState<Record<string,string>>({}),bankLocks=useRef(new Set<string>()),bankQueue=useRef(Promise.resolve());
 const [walletDeposit,setWalletDeposit]=useState<StaffTransfer|null>(null);
 const [onlineAccount,setOnlineAccount]=useState<string|null>(null);
 const {profile,scope,offline}=useAccount(),[date,setDate]=useState(initialDate??today()),[step,setStep]=useState<Step>('date'),data=useExpenses(scope,profile.uid,profile.role,date,true),staff=useStaffDirectory(scope),[report,setReport]=useState<SettlementReport|null>(null),[busy,setBusy]=useState(''),[error,setError]=useState(''),[awaitingReport,setAwaitingReport]=useState(false),[entryIndex,setEntryIndex]=useState(0),[confirmation,setConfirmation]=useState<null|{title:string;message:string;action:()=>Promise<void>;next?:Step;bank?:boolean}>(null),inFlight=useRef(false);
 const dayEntries=settlementEntries(retailerDSREntries(entries,directory),date),totals=settlementTotals(dayEntries,data.expenses),connected=ready&&data.ready&&!offline,snapshotMatched=ledgerLoaded&&data.loaded&&report?.date===date&&(reportMatches(report,dayEntries,data.expenses,data.handovers)&&cashRequestsMatch(report,dayEntries,data.expenses,data.handovers,data.transfers)),pending=dayEntries.filter(e=>e.status==='pending'),pendingExpenses=data.expenses.filter(e=>e.status==='pending'),pendingOnline=pending.filter(e=>['recovery','cash-sale'].includes(e.type)&&e.paymentAccount&&e.paymentAccount!=='cash');
 const closure=useDSRDayClose(scope,date,true),closed=closure.item;
 const changedSinceClose=!!closed&&connected&&dayCloseSignature(date,closed.staffId,dayEntries,data.expenses)!==closed.signature;
 const cashStates=dsrStaffCash(date,dayEntries,data.expenses,data.handovers,data.transfers),cashRows=cashToVerify(cashStates),cashTotal=cashRows.reduce((sum,row)=>sum+row.amount,0);
 const walletRows=data.transfers.filter(t=>t.status==='received'&&!!t.walletAmount);
 const legacyCashRequest=walletRows.length>0&&Object.entries(report?.cashRequests??{}).reduce((n,[id,amount])=>n+(data.handovers.some(h=>h.dsrRequestId===id)?0:amount),0)>cashTotal;
 const matched=snapshotMatched&&!legacyCashRequest;
 const onlineIds=[...new Set(['albaraka-ct','muhammad-easypaisa','col-abdul-waheed-easypaisa',...Object.keys(totals.online),...walletRows.flatMap(row=>row.walletDeposit??row.walletRequestedAccount??[])])],staffName=(id:string)=>staff.find(s=>s.uid===id)?.name??dayEntries.find(e=>e.createdBy===id)?.createdName??'Staff member';
 const exportState=useMemo(()=>{if(!matched||!report)return {model:null,error:''};try{return {model:makeDailyReport(report,entries,directory,data.expenses,data.handovers,staff,data.transfers),error:''};}catch(e){return {model:null,error:(e as Error).message};}},[matched,report,entries,directory,data.expenses,data.handovers,staff,data.transfers]);
 useEffect(()=>{if(profile.role!=='admin'||!connected||!exportState.model)return;void publishDSR(db,profile.uid,exportState.model).catch(e=>setError('Could not share approved DSR. '+(e as Error).message));},[exportState.model,connected,profile.uid,profile.role]);
 useEffect(()=>{setOnlineAccount(null);setReport(null);setError('');return onSnapshot(doc(db,'settlementReports',date),s=>setReport(s.exists()?s.data() as SettlementReport:null),()=>setError('Could not load the DSR approval. Reconnect and try again.'));},[date]);
 useEffect(()=>{if(matched)setAwaitingReport(false);if(!awaitingReport)return;const timer=setTimeout(()=>setAwaitingReport(false),15000);return()=>clearTimeout(timer);},[matched,awaitingReport]);
 useEffect(()=>{setEntryIndex(i=>Math.min(i,Math.max(0,dayEntries.length-1)));},[dayEntries.length]);
 const index=steps.findIndex(s=>s.id===step),activeEntry=dayEntries[entryIndex];
 function confirmBank(id:string,selected:Entry[]){
  if(bankLocks.current.has(id))return;
  bankLocks.current.add(id);setError('');setConfirmation(null);
  const update=(message:string)=>setBanks(current=>({...current,[id]:message}));
  update('Queued');
  bankQueue.current=bankQueue.current.then(async()=>{
   try{update('Checking receipts');await approveEntries(db,profile.uid,selected,update);}
   catch(reason){setError(cashAccountName(id)+' · '+(reason as Error).message);}
   finally{bankLocks.current.delete(id);setBanks(current=>{const next={...current};delete next[id];return next;});}
  });
 }
 const syncMessage=offline?'You’re offline. Reconnect to approve this DSR.':!ready
  ?ledgerStatus==='Saved on device · syncing'?'Uploading saved retailer entries…':ledgerStatus==='Sync incomplete · retry'?'Retailer ledger sync failed.':'Syncing the retailer ledger…'
  :'Syncing expenses and cash handovers…';
 function retryApprovalSync(){
  setError('');setConfirmation(null);
  if(!ready)onRetryLedger?.();
  if(!data.ready)data.retry();
 }
 async function run(action:()=>Promise<void>,next?:Step){if(inFlight.current)return false;if(!connected){setConfirmation(null);return false;}inFlight.current=true;setConfirmation(null);setError('');setBusy('Saving…');try{await action();if(next==='report')setAwaitingReport(true);if(next)setStep(next);return true;}catch(e){setError((e as Error).message+' Completed confirmations are kept. Review and retry the remaining items.');return false;}finally{inFlight.current=false;setBusy('');}}
 function confirm(title:string,message:string,action:()=>Promise<void>,next?:Step){setConfirmation({title,message,action,next});}
 function go(next:Step){setError('');setStep(next);}
 const blocked=index>=2&&!!pendingExpenses.length;
 const canApprove=connected&&!blocked&&!pendingOnline.length&&(dayEntries.length+data.expenses.length+data.handovers.length>0);
 function next(){
  if(blocked){setError('Verify or cancel pending expenses before continuing.');return;}
  if(step==='date'){
   if(!validBusinessDate(date)){setError('Choose a valid date.');return;}
   go(matched?'report':'entries');
  }else if(step==='online'){
   if(matched){go('report');return;}
   const cash=cashRows.map(row=>({...row,staffName:staffName(row.staffId)}));
   confirm(cashTotal?'Verify cash and approve DSR':'Approve DSR',
    cashTotal?`Verify Rs ${money(cashTotal)} for ${date}? The remaining entries will be approved. Imran or an admin can confirm receipt of the verified cash in Cash handovers.`:`Approve the remaining retailer entries for ${date}?`,
    async()=>{await approveDay(db,profile,date,dayEntries,data.expenses,data.handovers,setBusy,cash);setBusy('Preparing shared DSR…');await publishApprovedDay(db,profile.uid,date,entries,directory,staff);},'report');
  }else if(index>=0&&index<steps.length-1)go(steps[index+1].id);
 }

 if(report?.date===date&&(step==='date'||step==='report'))return <section className="daily-settlement" aria-label="Daily Sales Report"><label className="settlement-date">Report date<input aria-label="DSR date" type="date" max={today()} value={date} disabled={!!busy} onChange={e=>{if(!validBusinessDate(e.target.value))return;setDate(e.target.value);setStep('date');setError('');}}/></label>{error&&<p className="alert" role="alert">{error}</p>}{legacyCashRequest&&<p className="pending-notice">An earlier cash request includes a wallet amount. Reopen and approve this DSR to replace the unreceived request.</p>}<ApprovedDSR date={date} onReview={()=>go('entries')}/></section>;
 return <section className="daily-settlement settlement-wizard" aria-label="Daily Sales Report"><header className="dsr-step-header"><div><span>{step==='report'?'Complete':`Step ${index+1} of ${steps.length}`}</span><h2>{step==='report'?'Your daily report':steps[index]?.label}</h2></div>{step!=='date'&&<button type="button" className="dsr-date-chip" disabled={!!busy||Object.keys(banks).length>0} onClick={()=>go('date')}><CalendarDays size={15}/>{date}</button>}</header>{step!=='report'&&<div className="dsr-step-progress" aria-label={`Step ${index+1} of ${steps.length}`}>{steps.map((s,i)=><span className={i<=index?'active':''} key={s.id}/>)}</div>}
 <div className="dsr-step-body">{error&&<p className="wizard-error" role="alert">{error}</p>}{(busy||Object.keys(banks).length>0)&&<ApprovalProgress message={busy||Object.entries(banks).map(([id,msg])=>cashAccountName(id)+' · '+msg).join(' / ')}/>}{step!=='report'&&!connected&&<div className={data.error?'wizard-error':'dsr-sync-hint'} role={data.error?'alert':'status'}><span>{offline?syncMessage:data.error||syncMessage}</span>{!offline&&<button type="button" className="text-button" disabled={!!busy||Object.keys(banks).length>0} onClick={retryApprovalSync}>Retry sync</button>}</div>}
 {step==='date'&&<div className="dsr-date-step"><span className="dsr-step-hero"><CalendarDays size={34}/></span><label className="settlement-date">Report date<input aria-label="DSR date" type="date" max={today()} value={date} disabled={!!busy||Object.keys(banks).length>0} onChange={e=>{if(!validBusinessDate(e.target.value)){setError('Choose a valid date no later than today.');return;}setDate(e.target.value);setEntryIndex(0);setError('');}}/></label>{!matched&&(closed?<p className={changedSinceClose?'pending-notice':'settlement-approved'} role="status">{changedSinceClose?`Entries or expenses changed after ${closed.staffName} closed the day.`:`${closed.staffName} closed the day · Ready for review`}</p>:closure.ready&&<p className="dsr-step-help">Waiting for Tajammul to close the day.</p>)}<div className="dsr-day-glance"><span>Retailer entries</span><strong>{dayEntries.filter(e=>e.status!=='cancelled'&&['sale-return','sale','cash-sale','recovery'].includes(e.type)).length} entries</strong></div><p className={matched?'settlement-approved':'dsr-step-help'}>{matched?'Approved · your report is ready to open.':report?'This date has changed since approval. Review it again.':'One report for everyone. Follow the steps to check the day.'}</p>{matched&&<button className="text-button" onClick={()=>go('entries')}>Review this day</button>}</div>}
 {step==='entries'&&<><p className="dsr-step-help">Check sales, recoveries and changes. Edit or cancel an entry here; the final step confirms the remaining entries.</p>{activeEntry?<><div className="dsr-entry-counter"><span>Entry {entryIndex+1} of {dayEntries.length}</span><b>{pending.length} pending</b></div><article className={'review-card dsr-entry-card '+(activeEntry.status==='pending'?'provisional-entry':'')}><button className="activity-name" onClick={()=>onOpen(canonicalRetailerId(activeEntry.retailerId,directory))}>{directory.get(canonicalRetailerId(activeEntry.retailerId,directory))?.name??'Account'}</button><div className="review-heading"><strong>{labels[activeEntry.type]}</strong>{activeEntry.type!=='note-change'&&<b>Rs {money(activeEntry.amount)}</b>}</div><small>{activeEntry.number??'Earlier entry'} · By {entryAuthor(activeEntry,staff,profile)}</small>{activeEntry.type==='sale-return'&&<SaleReturnReview entry={activeEntry}/>} {activeEntry.paymentAccount&&<p>{cashAccountName(activeEntry.paymentAccount)}</p>}{!!activeEntry.discountPaisa&&<p>Discount Rs {money(activeEntry.discountPaisa)}</p>}{activeEntry.items?.map(item=><p key={item.productId}>{item.name} · {item.quantityPieces} pieces</p>)}{activeEntry.type==='note-change'&&<div className="note-comparison"><div><strong>Before</strong><p>{activeEntry.previousNote||'No notes'}</p></div><div><strong>After</strong><p>{activeEntry.note||'Clear notes'}</p></div></div>}<span className={activeEntry.status==='pending'?'pending-notice':'entry-review-status'}>{activeEntry.status==='pending'?'Pending':activeEntry.status==='cancelled'?'Cancelled':'Confirmed'}</span><div className="review-actions">{activeEntry.status!=='cancelled'&&activeEntry.type!=='note-change'&&<button className="secondary small" disabled={!!busy||Object.keys(banks).length>0} onClick={()=>onEdit(activeEntry)}>Edit entry</button>}{activeEntry.status==='pending'&&<button className="text-button danger-text" disabled={!!busy||!connected} onClick={()=>confirm('Cancel entry','Cancel this entry and reverse its provisional balance and stock?',async()=>{await reviewEntry(db,profile.uid,activeEntry,'cancelled',await freshBalanceContext(db,activeEntry));})}>Cancel entry</button>}</div></article><div className="dsr-item-pages"><button className="secondary small" disabled={!entryIndex||!!busy} onClick={()=>setEntryIndex(n=>n-1)}><ArrowLeft size={17}/>Previous entry</button><button className="secondary small" disabled={entryIndex+1===dayEntries.length||!!busy} onClick={()=>setEntryIndex(n=>n+1)}>Next entry<ArrowRight size={17}/></button></div></>:<div className="dsr-step-empty"><CheckCircle2/>No entries on this date.</div>}</>}
 {step==='expenses'&&<><p className="dsr-step-help">Verify or cancel each pending staff expense before continuing. Accountant expenses are reviewed separately.</p><ExpensePanel origin="dsr" date={date} data={data}/></>}
 {index>=2&&pendingExpenses.length>0&&<p className="pending-notice" role="status">{pendingExpenses.length} expense{pendingExpenses.length===1?'':'s'} awaiting verification{step!=='expenses'&&<button className="text-button" onClick={()=>go('expenses')}>Review expenses</button>}</p>}
 {step==='online'&&<><p className="dsr-step-help">Check the payment in each account, then confirm that account separately.</p>{onlineIds.map(id=>{const selected=pendingOnline.filter(e=>e.paymentAccount===id),receiptCount=onlineDSRReceipts(dayEntries,id).length,walletAmount=walletRows.filter(row=>(row.walletDeposit??row.walletRequestedAccount)===id).reduce((sum,row)=>sum+(row.walletAmount??0),0);return <article className={'dsr-channel-card '+(!selected.length?'confirmed':'')} key={id}><span className="dsr-channel-icon"><Building2 size={23}/></span><button type="button" className="dsr-channel-summary" aria-label={'View receipts in '+cashAccountName(id)} onClick={()=>setOnlineAccount(id)}><h3>{cashAccountName(id)}</h3><strong>Rs {money(totals.online[id]??0)}</strong>{walletAmount>0&&<small>Staff wallet deposits · Rs {money(walletAmount)}</small>}<small>{selected.length?selected.length+' receipts to confirm':'No pending receipts'}</small><span>View {receiptCount} {receiptCount===1?'receipt':'receipts'}</span></button><button className={selected.length?'primary small':'dsr-confirmed-label'} disabled={!!banks[id]||(!connected&&(!Object.keys(banks).length||!navigator.onLine))||!selected.length} onClick={()=>setConfirmation({title:'Confirm '+cashAccountName(id),message:`Confirm ${selected.length} receipts in ${cashAccountName(id)}?`,bank:true,action:async()=>confirmBank(id,selected)})}>{banks[id]|| (selected.length?'Confirm':<><Check size={16}/>Done</>)}</button></article>;})}{totals.unassigned>0&&<p className="dsr-step-help">Rs {money(totals.unassigned)} in older receipts has no recorded payment account.</p>}<article className="dsr-cash-card"><Wallet size={22}/><h3>Staff cash after expenses</h3><div className="dsr-cash-expected"><span>To verify for {date}</span><strong>Rs {money(cashTotal)}</strong></div>{cashRows.map(row=><div className="dsr-cash-received" key={row.staffId}><span>{staffName(row.staffId)}</span><b>Rs {money(row.amount)}</b></div>)}{!!cashTotal&&<p className="dsr-step-help">After you verify, confirm physical receipt in Cash handovers.</p>}</article></>}
  {step==='online'&&walletRows.length>0&&<section className="settlement-section" aria-label="Staff wallet deposits">
  <h2>Staff wallet deposits</h2>
  <div className="staff-transfer-list">{walletRows.map(row=><CashHandoverCard key={row.id} name={row.recipientName+'’s wallet'}
   context={(row.walletDeposit||row.walletRequestedAccount?cashAccountName(row.walletDeposit??row.walletRequestedAccount??undefined):'Staff wallet')+' · Collected in cash'}
   amount={row.walletAmount??0} tone={row.walletDeposit?'received':'pending'}
   status={row.walletDeposit?'Confirmed':row.walletRequestedAccount?'Awaiting confirmation':'Awaiting deposit'}
   actions={!row.walletDeposit&&<button type="button" className="secondary" disabled={!connected} onClick={()=>setWalletDeposit(row)}>Confirm wallet deposit</button>}/>)}</div>
 </section>}
 {walletDeposit&&<WalletDeposit row={walletDeposit} onClose={()=>setWalletDeposit(null)} onSaved={()=>setWalletDeposit(null)}/>}
 {step==='report'&&<ApprovedDSR date={date} onReview={()=>go('entries')}/>}
 </div><footer className="dsr-step-footer">{step!=='date'&&<button className="secondary" disabled={!!busy||Object.keys(banks).length>0} onClick={()=>go(step==='report'?'online':steps[Math.max(0,index-1)].id)}><ArrowLeft size={18}/>Back</button>}{step!=='report'&&<button className="primary" disabled={!!busy||Object.keys(banks).length>0||!data.loaded||!ledgerLoaded||blocked||step==='online'&&!matched&&!canApprove} onClick={next}>{step==='online'?(matched?'View approved report':cashTotal?'Verify cash & approve DSR':'Approve DSR'):step==='date'&&matched?'View approved report':'Next'}{step==='online'?<CheckCircle2 size={19}/>:<ArrowRight size={19}/>}</button>}{step==='report'&&<button className="text-button" onClick={()=>go('date')}>Another date</button>}</footer>
 {onlineAccount&&<OnlineReceiptDetails account={onlineAccount} entries={dayEntries} directory={directory} onClose={()=>setOnlineAccount(null)}/>}
 {confirmation&&<Confirmation title={confirmation.title} message={confirmation.message} onClose={()=>setConfirmation(null)} onConfirm={()=>confirmation.bank?void confirmation.action():void run(confirmation.action,confirmation.next)}/>}
 </section>;
}
function Confirmation({title,message,onClose,onConfirm}:{title:string;message:string;onClose:()=>void;onConfirm:()=>void}){const panel=useRef<HTMLElement>(null);useTagDialog(panel,onClose);return <div className="form-backdrop"><section ref={panel} className="form-sheet settlement-confirm" role="dialog" aria-modal="true" aria-label={title}><h2>{title}</h2><p>{message}</p><div className="review-actions"><button className="secondary" onClick={onClose}>Back</button><button className="primary" onClick={onConfirm}><Check size={18}/>Confirm</button></div></section></div>;}
