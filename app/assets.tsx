'use client';
import {useEffect,useRef,useState} from 'react';
import {Pencil,Plus,ArrowUpRight,Landmark,Archive} from 'lucide-react';
import {collection,doc,onSnapshot,serverTimestamp,setDoc} from '@/lib/firestore';
import {db} from '@/lib/firebase';
import {money,parseAmount} from '@/lib/ledger';
import {changeAsset,type Asset} from '@/lib/asset-writes';
import {CASH_ACCOUNTS,cashAccountName,type CashAccountId} from '@/lib/cash-accounts';
import './assets.css';
import type {RefundableDeposit} from '@/lib/refundable-deposits';
import {useAccount} from './auth-gate';

type Action={kind:'add'}|{kind:'edit'|'sell';row:Asset};
function AssetForm({action,uid,close}:{action:Action;uid:string;close:()=>void}){
 const modal=useRef<HTMLDialogElement>(null),lock=useRef(false);
 const row=action.kind==='add'?null:action.row,sell=action.kind==='sell';
 const [name,setName]=useState(row?.name??''),[worth,setWorth]=useState(row&&!sell?(row.worthPaisa/100).toFixed(2):'');
 const [account,setAccount]=useState<CashAccountId|''|'-'>('-'),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{const el=modal.current!;el.showModal();return()=>el.close();},[]);
 return <dialog className="asset-modal" ref={modal} aria-labelledby="asset-title" onCancel={e=>{e.preventDefault();if(!busy)close();}}>
 <form onSubmit={async e=>{
  e.preventDefault();if(lock.current)return;
  try{
   const value=parseAmount(worth);
   if(!name.trim())throw Error('Enter the asset name.');
   if(!navigator.onLine)throw Error('Connect to save changes.');
   lock.current=true;setBusy(true);setError('');
   if(action.kind==='sell'){
    if(account==='-')throw Error('Choose where the payment went.');
    await changeAsset(db,uid,action.row,{kind:'sell',amount:value,account});
   }else if(action.kind==='edit')await changeAsset(db,uid,action.row,{kind:'edit',name,worthPaisa:value});
   else await setDoc(doc(collection(db,'assets')),{name:name.trim(),worthPaisa:value,createdBy:uid,createdAt:serverTimestamp()});
   close();
  }catch(reason){setError((reason as Error).message);}finally{lock.current=false;setBusy(false);}
 }}>
 <h2 id="asset-title">{sell?'Sell asset':row?'Edit asset':'Add asset'}</h2>
 {sell&&row?<p><strong>{row.name}</strong><br/>Current value · Rs {money(row.worthPaisa)}</p>:
 <label>Asset name<input required maxLength={200} disabled={busy} value={name} onChange={e=>setName(e.target.value)}/></label>}
 <label>{sell?'Sale price':'Current value'} (Rs)<input required inputMode="decimal" placeholder="0.00" disabled={busy} value={worth} onChange={e=>setWorth(e.target.value)}/></label>
 {sell&&<>
 <label>Payment destination<select disabled={busy} value={account} onChange={e=>setAccount(e.target.value as typeof account)}>
 <option value="-" disabled>Choose destination</option>
 {CASH_ACCOUNTS.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
 <option value="">No account entry</option></select></label>
 <p>{account===''?'No bank or cash balance will change.':account!=='-'?'The sale price will be added to '+cashAccountName(account)+'. ':''} This sets the asset value to zero and moves it to sale history. This sale is final.</p></>}
 {error&&<p role="alert">{error}</p>}
 <footer><button type="button" disabled={busy} onClick={close}>Cancel</button><button className="primary" disabled={busy||sell&&account==='-'}>{busy?'Saving…':sell?'Confirm sale':row?'Save changes':'Add asset'}</button></footer>
 </form></dialog>;
}

export default function Assets(){
 const {profile}=useAccount();
 const [refundable,setRefundable]=useState<number>();
 const [rows,setRows]=useState<Asset[]|null>(null),[error,setError]=useState(''),[action,setAction]=useState<Action>();
 useEffect(()=>{
  if(profile.role!=='admin')return;
  return onSnapshot(collection(db,'assets'),s=>setRows(s.docs.map(row=>({...row.data(),id:row.id} as Asset)).sort((a,b)=>a.name.localeCompare(b.name))),e=>setError(e.message));
 },[profile.role,profile.uid]);
 useEffect(()=>{
  if(profile.role!=='admin')return;
  return onSnapshot(collection(db,'refundableDeposits'),snapshot=>setRefundable(snapshot.docs.reduce((sum,d)=>sum+(d.data() as RefundableDeposit).remaining,0)),e=>setError(e.message));
 },[profile.role,profile.uid]);
 if(profile.role!=='admin')return null;
 const active=rows?.filter(a=>!a.sale)??[],sold=rows?.filter(a=>a.sale).sort((a,b)=>b.sale!.date.localeCompare(a.sale!.date))??[];
 return <section className="asset-book">
 <header><Landmark size={21}/>Total asset value<strong>{rows&&refundable!==undefined?'Rs '+money(active.reduce((n,r)=>n+r.worthPaisa,refundable)):'Loading…'}</strong>
 <span>{active.length} active · {sold.length} sold</span>{!!refundable&&<span>Refundable deposits · Rs {money(refundable)}</span>}</header>
 <div className="asset-tools"><h2>Active assets</h2><button className="primary" onClick={()=>setAction({kind:'add'})}><Plus size={16}/>Add asset</button></div>
 {error&&<p role="alert">{error}</p>}
 {rows&&!active.length&&<p>No active assets.</p>}
 {active.map(row=><article key={row.id}>
 <h3>{row.name}</h3><strong>Rs {money(row.worthPaisa)}</strong>
 <footer><button onClick={()=>setAction({kind:'edit',row})}><Pencil size={15}/>Edit</button>
 <button onClick={()=>setAction({kind:'sell',row})}><ArrowUpRight size={17}/>Sell</button></footer></article>)}
 {sold.length>0&&<details><summary><Archive size={17}/> Sale history ({sold.length})</summary>
 {sold.map(({id,name,sale})=>sale&&<article key={id}><h3>{name}</h3><strong>Rs {money(sale.amount)}</strong>
 <small>{sale.date} · {sale.account?cashAccountName(sale.account):'No account entry'}</small><small>Previous value · Rs {money(sale.previous)}</small></article>)}</details>}
 {action&&<AssetForm action={action} uid={profile.uid} close={()=>setAction(undefined)}/>}
 </section>;
}
