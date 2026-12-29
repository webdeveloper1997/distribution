'use client';
import {adjustmentLabel} from '@/lib/pnl';
import {createContext,useContext,useEffect,useMemo,useState} from 'react';
import {collection,limit,onSnapshot,orderBy,query,where} from '@/lib/firestore';
import {db} from '@/lib/firebase';
import {parseRequest,projections,requestId,type Approval,type RequestBody} from '@/lib/approval';
import {decide} from '@/lib/approval-writes';
import {cashAccountName} from '@/lib/cash-accounts';
import {reviewReturn} from '@/lib/sale-return-writes';
import {canonicalRetailerId} from '@/lib/retailer-merge';
import {money,type Entry,type Retailer} from '@/lib/ledger';
import type {BalanceContext} from '@/lib/trade-writes';
import {useAccount} from './auth-gate';
import {Check,CheckCheck,Clock3,Search,ShieldCheck,Package,ArrowDownLeft,ArrowLeftRight,ReceiptText,RotateCcw,X} from 'lucide-react';
import {formatUnitPrice} from '@/lib/price-input';
import styles from './transaction-approvals.module.css';

export const Preview=createContext(projections([]));
export const usePreview=()=>useContext(Preview);
function useRequests(scope:string,history=false){
 const [state,set]=useState<{scope:string;rows:Approval[];error?:string}>();
 useEffect(()=>{
  if(!scope)return;
  const ref=collection(db,'approvalRequests');
  return onSnapshot(history?query(ref,orderBy('reviewedAt','desc'),limit(40)):query(ref,where('status','==','pending')),snapshot=>{
   const rows=snapshot.docs.map(doc=>{
    const {uid,body,status}=doc.data();let data=null;
    try{const parsed=parseRequest(body);if(requestId(parsed)===doc.id)data=parsed;}catch{}
    return {id:doc.id,uid,body,status,data};
   });
   set({scope,rows});
  },()=>set({scope,rows:[],error:'Unable to sync accountant approvals. Pending changes may be missing.'}));
 },[scope,history]);
 return state?.scope===scope?state:undefined;
}
export function useApprovals(scope:string,returns:Entry[]){
 const pending=useRequests(scope);
 const preview=useMemo(()=>projections(pending?.rows??[],returns),[pending,returns]);
 return {preview,pending};
}
function Details({d,parties,names}:{d:RequestBody;parties:Map<string,Retailer>;names:Map<string,string>}){
 const lines=d.kind==='ledger'?d.rows[0].items:'items' in d?d.items:null;
 return <>
 {d.kind==='ledger'?<div className={styles.breakdown}>{d.rows.map(row=><div className={styles.ledgerRow} key={row.id}><div><strong>{typeLabel(row.type)}</strong><small>{row.walletReceipt?'My wallet':row.paymentAccount?cashAccountName(row.paymentAccount):row.type==='sale'?'On credit':row.type==='adjustment'?adjustmentLabel(row.amount,false,row.pnl):'Account entry'}</small>{row.note&&<p>{row.note}</p>}{!!row.discountPaisa&&<small>Discount: Rs {money(row.discountPaisa)}</small>}</div><b>Rs {money(row.amount)}</b></div>)}</div>:<>
 <dl className={styles.facts}>
 {'payment' in d&&<div><dt>Payment</dt><dd>{d.payment==='credit'?'On credit':d.payment==='advance'?'Vendor advance':'Paid now'}</dd></div>}
 {'account' in d&&(!('payment' in d)||d.payment==='cash')&&<div><dt>Account</dt><dd>{d.account==='staff'&&d.kind==='expense'?d.staffName:cashAccountName(d.account)}</dd></div>}
 {d.kind==='transfer'&&<><div><dt>From</dt><dd>{cashAccountName(d.from)}</dd></div><div><dt>To</dt><dd>{cashAccountName(d.to)}</dd></div></>}
 {d.kind==='move'&&<div><dt>Destination</dt><dd>{d.delta>0?'Office':'Warehouse'}</dd></div>}
 {d.kind==='expense'&&<div><dt>Category</dt><dd>{d.categoryName}</dd></div>}
 {d.kind==='bank-payment'&&<div><dt>Financing account</dt><dd>{d.financeId}</dd></div>}
 {d.kind==='handover'&&<div><dt>Staff handover</dt><dd>{d.transferId}</dd></div>}
 </dl>
 {d.kind==='expense'&&<p className={styles.note}>{d.description}</p>}
 {d.kind==='adjustment'&&<p className={styles.note}>{d.reason}<small>{adjustmentLabel(d.amount,true,d.pnl)}</small></p>}
 {'note' in d&&d.note&&<p className={styles.note}>{d.note}</p>}
 </>}
 {!!lines?.length&&<details className={styles.products}><summary><Package size={15}/>{lines.length} {lines.length===1?'product':'products'}<span>View items</span></summary><div>{lines.map(line=><div className={styles.product} key={line.productId}><div><strong>{names.get(line.productId)??line.name}</strong><small>{line.quantityPieces} pcs · {line.stockLocation==='office'?'Office':'Warehouse'}</small><small>Rs {formatUnitPrice(line)} / {line.priceBasis}</small></div><b>Rs {money(line.amount)}</b></div>)}</div></details>}
 </>;
}
const labels:Record<string,string>={ledger:'Retailer / customer entries',sale:'Credit sale','cash-sale':'Cash sale',recovery:'Recovery',purchase:'Stock purchase',payment:'Vendor payment',adjustment:'Balance adjustment',expense:'Expense',transfer:'Account transfer',deposit:'Money added',withdrawal:'Money withdrawn',move:'Stock movement','bank-payment':'Bank payment',handover:'Cash handover'};
function typeLabel(kind:string){return labels[kind]??kind;}
function businessDate(value:string){const date=new Date(value+'T12:00:00+05:00');return Number.isNaN(date.getTime())?value:new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Karachi'}).format(date);}
function requestHeading(d:RequestBody,parties:Map<string,Retailer>,names:Map<string,string>){
 if(d.kind==='ledger')return parties.get(d.rows[0].retailerId)?.name??'Retailer / customer';
 if('vendorId' in d)return names.get(d.vendorId)??'Vendor';
 if(d.kind==='expense')return d.categoryName;
 if(d.kind==='move')return names.get(d.productId)??'Stock transfer';
 if(d.kind==='transfer')return cashAccountName(d.from)+' → '+cashAccountName(d.to);
 if('account' in d)return cashAccountName(d.account);
 return 'Cash from staff';
}
export default function TransactionApprovals({returns,pending,parties,context,ready}:{returns:Entry[];pending:ReturnType<typeof useRequests>;parties:Map<string,Retailer>;context:(r:Retailer)=>BalanceContext;ready:boolean}){
 const {profile,scope}=useAccount(),history=useRequests(scope,true);
 const [names,setNames]=useState(new Map<string,string>()),[busy,setBusy]=useState(''),[error,setError]=useState('');
 const [tab,setTab]=useState<'pending'|'history'>('pending'),[search,setSearch]=useState(''),[kind,setKind]=useState('all');
 useEffect(()=>{
  const stops=['vendors','inventoryViews'].map(path=>onSnapshot(collection(db,path),snap=>setNames(old=>new Map([...old,...snap.docs.map(d=>[d.id,d.data().name] as const)])),()=>setError('Could not load names.')));
  return ()=>stops.forEach(stop=>stop());
 },[scope]);
 async function review(row:Approval,approve:boolean){
  setBusy(row.id);setError('');
  const party=row.data?.kind==='ledger'?parties.get(row.data.rows[0].retailerId):undefined;
  try{await decide(db,profile,scope,row,approve,party&&ready?context(party):undefined);}
  catch(e){setError((e as Error).message);}
  finally{setBusy('');}
 }
 async function reviewCredit(row:Entry,approve:boolean){
  const party=parties.get(canonicalRetailerId(row.retailerId,parties));
  setBusy(row.id);setError('');
  try{await reviewReturn(db,profile.uid,row,approve?'approved':'cancelled',party&&ready?context(party):undefined);}
  catch(e){setError((e as Error).message);}
  finally{setBusy('');}
 }
 const openReturns=returns.filter(e=>e.status==='pending');
 function credit(row:Entry){
  const info=row.returnInfo;
  return <article key={row.id} className={styles.card}>
   <header className={styles.cardHeader}><span className={styles.icon}><RotateCcw size={21}/></span><div><small>Sale return · {businessDate(row.date)}</small><h3>{parties.get(row.retailerId)?.name??'Retailer'}</h3></div><span className={row.status==='pending'?styles.pending:row.status==='cancelled'?styles.rejected:styles.approved}>{row.status==='pending'?'Pending':row.status==='cancelled'?'Rejected':'Approved'}</span></header>
   <div className={styles.amount}><small>Return value</small><strong><span>Rs</span> {money(row.amount)}</strong></div>
   <p className={styles.note}>{info?.productName}<small>{info?.quantityPieces} pcs · {info?.condition}</small></p><dl className={styles.facts}><div><dt>Settlement</dt><dd>{info?.settlement==='credit'?'Account credit':info?.refundAccount?cashAccountName(info.refundAccount):'Refund'}</dd></div></dl>{row.note&&<p className={styles.note}>{row.note}</p>}
   {profile.role==='admin'&&row.status==='pending'&&<footer className={styles.actions}><button className={styles.rejectButton} disabled={!!busy} onClick={()=>reviewCredit(row,false)}><X size={17}/>Reject</button><button className={styles.approveButton} disabled={!!busy||!ready} onClick={()=>reviewCredit(row,true)}><Check size={18}/>{busy===row.id?'Saving…':'Approve'}</button></footer>}
  </article>;
 }
 function card(row:Approval){
  const open=row.status==='pending',d=row.data,date=d?(d.kind==='ledger'?d.rows[0].date:d.date):'',label=d?d.kind==='ledger'?d.rows.length>1?d.rows[0].type==='recovery'?'Split recovery':'Sale + recovery':typeLabel(d.rows[0].type):typeLabel(d.kind):'Invalid submission',Icon=d?.kind==='purchase'?Package:d?.kind==='transfer'||d?.kind==='move'?ArrowLeftRight:d?.kind==='ledger'&&d.rows[0].type==='recovery'?ArrowDownLeft:ReceiptText;
  const amount=d?(d.kind==='ledger'?(d.rows[0].type==='recovery'?d.rows.reduce((sum,r)=>sum+r.amount,0):d.rows[0].amount):d.kind==='move'?null:d.amount):null;
  return <article key={row.id} className={styles.card}>
   <header className={styles.cardHeader}><span className={styles.icon}><Icon size={21}/></span><div><small>{label}{date?' · '+businessDate(date):''}</small><h3>{d?requestHeading(d,parties,names):'Check submission details'}</h3></div><span className={open?styles.pending:row.status==='approved'?styles.approved:styles.rejected}>{open?'Pending':row.status==='approved'?'Approved':'Rejected'}</span></header>
   <div className={styles.amount}><small>{d?.kind==='ledger'&&d.rows.length>1?d.rows[0].type==='recovery'?'Total recovery':typeLabel(d.rows[0].type):label}</small><strong>{amount!==null?<><span>Rs</span> {money(amount)}</>:d?.kind==='move'?<>{Math.abs(d.delta)} <span>pieces</span></>:'Review required'}</strong></div>
   {d?<Details d={d} parties={parties} names={names}/>:<p className="alert">Invalid request. Reject and request a new submission.</p>}
   <details className={styles.reference}><summary>Submission reference</summary><code>{row.id}</code></details>
   {open&&profile.role==='admin'&&<footer className={styles.actions}><button className={styles.rejectButton} disabled={!!busy} onClick={()=>review(row,false)}><X size={17}/>Reject</button><button className={styles.approveButton} disabled={!!busy||!row.data||row.data.kind==='ledger'&&!ready} onClick={()=>review(row,true)}><Check size={18}/>{busy===row.id?'Saving…':'Approve'}</button></footer>}
  </article>;
 }
 const pendingCount=(pending?.rows.length??0)+openReturns.length,reviewed=(history?.rows??[]).filter(r=>r.status!=='pending'),reviewedReturns=returns.filter(e=>e.status!=='pending').slice(0,20),queryText=search.trim().toLowerCase();
 const requests=(tab==='pending'?pending?.rows??[]:reviewed).filter(r=>(kind==='all'||r.data?.kind===kind)&&(!queryText||[r.id,r.body,r.data?requestHeading(r.data,parties,names):''].join(' ').toLowerCase().includes(queryText)));
 const returnRows=(tab==='pending'?openReturns:reviewedReturns).filter(r=>(kind==='all'||kind==='return')&&(!queryText||[parties.get(r.retailerId)?.name,r.returnInfo?.productName,r.note,r.amount/100,r.date].join(' ').toLowerCase().includes(queryText)));
 const loading=tab==='pending'?!pending:!history;
 const failed=tab==='pending'?pending?.error:history?.error;
 return <section className={styles.page} aria-label="Transaction approvals">
 <header className={styles.heading}><span className={styles.headingIcon}><ShieldCheck size={25}/></span><div><span className={styles.eyebrow}>ADMIN REVIEW</span><h2>Transaction approvals</h2><p>Accountant submissions and sale returns</p></div></header>
 <div className={styles.overview}><div><small>Waiting for your review</small><strong>{pending&&!pending.error?pendingCount:'—'}</strong><span>{pendingCount===1?'submission':'submissions'}</span></div><Clock3 size={29}/></div>
 <div className={styles.tabs} role="tablist" aria-label="Approval queue"><button role="tab" aria-selected={tab==='pending'} onClick={()=>setTab('pending')}><Clock3 size={16}/>Pending <b>{pendingCount}</b></button><button role="tab" aria-selected={tab==='history'} onClick={()=>setTab('history')}><CheckCheck size={17}/>Recently reviewed</button></div>
 <div className={styles.filters}><label className={styles.search}><Search size={18}/><input aria-label="Search approvals" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search party, reference or details"/>{search&&<button aria-label="Clear approval search" onClick={()=>setSearch('')}><X size={17}/></button>}</label><select aria-label="Transaction type" value={kind} onChange={e=>setKind(e.target.value)}><option value="all">All transactions</option>{['ledger','purchase','payment','expense','transfer','deposit','withdrawal','adjustment','move','bank-payment','handover','return'].map(k=><option value={k} key={k}>{k==='return'?'Sale returns':k==='adjustment'?'Vendor adjustments':typeLabel(k)}</option>)}</select></div>
 {(error||pending?.error||history?.error)&&<p role="alert" className="alert">{error||pending?.error||history?.error}</p>}
 {loading?<p className={styles.empty} role="status">Loading submissions…</p>:failed?<div className={styles.empty}><h3>Submissions unavailable</h3><p>Reconnect and reopen this page to load the queue.</p></div>:!requests.length&&!returnRows.length?<div className={styles.empty}><CheckCheck size={32}/><h3>{search||kind!=='all'?'No matching submissions':tab==='pending'?'All caught up':'No reviewed submissions yet'}</h3><p>{search||kind!=='all'?'Try another search or transaction type.':tab==='pending'?'New submissions will appear here for your review.':'Approved and rejected entries will appear here.'}</p></div>:<div className={styles.cards}>{returnRows.map(credit)}{requests.map(card)}</div>}
 </section>;
}
