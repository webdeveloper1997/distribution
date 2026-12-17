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
 {d.kind==='ledger'?<><b>{parties.get(d.rows[0].retailerId)?.name??d.rows[0].retailerId}</b>{d.rows.map(row=><div key={row.id}>{row.date} · {row.type} · Rs {money(row.amount)} {row.paymentAccount&&cashAccountName(row.paymentAccount)} {row.note}{row.type==='adjustment'&&' · '+adjustmentLabel(row.amount,false,row.pnl)}{!!row.discountPaisa&&' · Discount Rs '+money(row.discountPaisa)}</div>)}</>:<>
 <b>{d.date} · {d.kind} {'amount' in d&&'· Rs '+money(d.amount)}</b>
 <div>{'vendorId' in d&&(names.get(d.vendorId)??d.vendorId)} {'payment' in d&&d.payment}
 {d.kind==='move'&&(names.get(d.productId)??d.productId)+' · '+Math.abs(d.delta)+(d.delta>0?' pieces to office':' pieces to warehouse')}
 {d.kind==='bank-payment'&&'Albaraka · '+d.financeId}{d.kind==='handover'&&'Cash from staff · '+d.transferId}{d.kind==='transfer'&&cashAccountName(d.from)+' → '+cashAccountName(d.to)}
 {'account' in d&&(!('payment' in d)||d.payment==='cash')&&(' · '+(d.account==='staff'&&d.kind==='expense'?d.staffName:cashAccountName(d.account)))}</div>
 {'note' in d?d.note:d.kind==='expense'?d.categoryName+' · '+d.description:d.kind==='adjustment'?d.reason+' · '+adjustmentLabel(d.amount,true,d.pnl):''}</>}
 {lines?.map(line=><div key={line.productId}>{names.get(line.productId)??line.name} · {line.quantityPieces} pcs · {line.stockLocation??'warehouse'} · Rs {money(line.amount)}</div>)}
 </>;
}
export default function TransactionApprovals({returns,pending,parties,context,ready}:{returns:Entry[];pending:ReturnType<typeof useRequests>;parties:Map<string,Retailer>;context:(r:Retailer)=>BalanceContext;ready:boolean}){
 const {profile,scope}=useAccount(),history=useRequests(scope,true);
 const [names,setNames]=useState(new Map<string,string>()),[busy,setBusy]=useState(''),[error,setError]=useState('');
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
  return <article key={row.id} className={row.status==='pending'?'pending-balance':row.status==='approved'?'verified-balance':''}>
   <small>Sale return · {row.status} · {row.date}</small>
   <b>{parties.get(row.retailerId)?.name} · Rs {money(row.amount)} · {info?.settlement} {info?.refundAccount&&cashAccountName(info.refundAccount)}</b>
   {info?.productName} · {info?.quantityPieces} pcs · {info?.condition} · {row.note}
   {profile.role==='admin'&&row.status==='pending'&&<footer><button className="secondary" disabled={!!busy} onClick={()=>reviewCredit(row,false)}>Reject</button><button className="primary" disabled={!!busy||!ready} onClick={()=>reviewCredit(row,true)}>Approve</button></footer>}
  </article>;
 }
 function card(row:Approval){
  const open=row.status==='pending';
  return <article key={row.id} className={open?'pending-balance':row.status==='approved'?'verified-balance':''}>
   <small>{open?'Pending approval':row.status==='approved'?'Approved':'Rejected'} · {row.id}</small>
   {row.data?<Details d={row.data} parties={parties} names={names}/>:<p>Invalid request. Reject and request a new submission.</p>}
   {open&&profile.role==='admin'&&<footer><button className="secondary" disabled={!!busy} onClick={()=>review(row,false)}>Reject</button><button className="primary" disabled={!!busy||!row.data||row.data.kind==='ledger'&&!ready} onClick={()=>review(row,true)}>{busy===row.id?'Saving…':'Approve'}</button></footer>}
  </article>;
 }
 return <section className="approval-list"><h2>Accountant submissions · {pending?pending.rows.length+openReturns.length:'…'}</h2>
 {(error||history?.error)&&<p role="alert" className="alert">{error||history?.error}</p>}
 {pending&&!pending.error&&!pending.rows.length&&!openReturns.length&&<p>All caught up</p>}{openReturns.map(credit)}{pending?.rows.map(card)}
 <h3>Recently reviewed</h3>{history?.rows.map(card)}{returns.filter(e=>e.status!=='pending').slice(0,20).map(credit)}</section>;
}
