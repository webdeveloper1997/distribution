'use client';
import {useEffect,useRef,useState} from 'react';
import {collection,documentId,getDocs,limit,orderBy,query,startAfter,where,type QueryDocumentSnapshot} from '@/lib/firestore';
import {db} from '@/lib/firebase';
import {hasAdminPermissions} from '@/lib/account-access';
import {today} from '@/lib/ledger';
import {printActionLabel,type PrintEvent} from '@/lib/printing/print-activity';
import {useAccount} from './auth-gate';
export default function PrintActivity(){
 const {profile}=useAccount(),allowed=hasAdminPermissions(profile.role),[date,setDate]=useState(today),[revision,setRevision]=useState(0),[rows,setRows]=useState<PrintEvent[]>([]),[busy,setBusy]=useState(false),[more,setMore]=useState(false),[error,setError]=useState(''),cursor=useRef<QueryDocumentSnapshot|null>(null),generation=useRef(0);
 async function load(append=false){const run=generation.current;setBusy(true);setError('');try{const result=await getDocs(query(collection(db,'printEvents'),where(documentId(),'>=',date+'-'),where(documentId(),'<',date+'~'),orderBy(documentId(),'desc'),...(append&&cursor.current?[startAfter(cursor.current)]:[]),limit(30)));if(run!==generation.current)return;cursor.current=result.docs.at(-1)??null;const page=result.docs.map(d=>({...d.data(),id:d.id}) as PrintEvent);setRows(previous=>append?[...previous,...page]:page);setMore(result.size===30);}catch(e){if(run===generation.current)setError((e as Error).message);}finally{if(run===generation.current)setBusy(false);}}
 useEffect(()=>{generation.current++;setRows([]);cursor.current=null;setMore(false);if(allowed)void load();return()=>{generation.current++;};},[date,revision,allowed]);
 const time=(value:unknown)=>{const d=typeof value==='string'?new Date(value):(value as {toDate?:()=>Date})?.toDate?.();return d&&!Number.isNaN(d.getTime())?d.toLocaleString('en-PK',{timeZone:'Asia/Karachi',dateStyle:'medium',timeStyle:'short'}):'Waiting for sync';};
 if(!allowed)return null;
 return <section className="print-activity"><header><h2>Print Activity</h2><p className="quiet">Print requests and office-copy skips. Requests do not confirm paper printed or delivered. Offline activity appears after the device reconnects.</p></header><div className="thermal-actions"><label>Date <input type="date" value={date} onChange={e=>setDate(e.target.value||today())}/></label><button className="secondary" disabled={busy} onClick={()=>setRevision(n=>n+1)}>Refresh</button></div>{error&&<p role="alert" className="alert">{error}</p>}{rows.map(row=><article className="print-activity-row" key={row.id}><strong>{row.actorName} · {printActionLabel(row.action)}</strong><p>{row.references.join(' + ')} · {row.kind==='statement'?'Statement':'Receipt'}{row.method!=='none'?' · '+row.method:''}</p><small>Device: {time(row.createdAt)}<br/>Received: {time(row.receivedAt)}{row.reason==='retry'?' · Reprint':''}{row.reason==='dismissed'?' · Preview closed':''}</small></article>)}{!busy&&!rows.length&&!error&&<p className="quiet">No print activity for this date.</p>}{busy&&<p role="status">Loading activity…</p>}{more&&<button className="secondary" disabled={busy} onClick={()=>void load(true)}>Load more</button>}</section>;
}
