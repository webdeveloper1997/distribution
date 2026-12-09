'use client';
import {useEffect,useMemo,useState} from 'react';
import {readAccountArchives} from '@/lib/archive-reader';
import {readArchiveCache,saveArchiveCache} from '@/lib/ledger-cache';
import {ArrowDownLeft,ArrowUpRight,BookOpen,ChevronDown,RefreshCw} from 'lucide-react';
import {money} from '@/lib/ledger';
import {useAccount} from './auth-gate';
export type HistoricTransaction={row:number;date:string;type:string;reference:string;account:string;debit:number;credit:number;balance:number};
export type LedgerArchive={id:string;startDate:string;endDate:string;reportedDebit:number;reportedCredit:number;reportedClosing:number;retailerIds:string[];transactions:HistoricTransaction[]};
const fullDate=(date:string)=>new Date(date+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
export default function LedgerHistory({retailerId,retailerIds=[retailerId]}:{retailerId:string;retailerIds?:string[]}){
 const idsKey=JSON.stringify([...new Set(retailerIds)].sort());
 const {scope}=useAccount();
 const [archives,setArchives]=useState<LedgerArchive[]>([]),[loaded,setLoaded]=useState(false),[error,setError]=useState(''),[limit,setLimit]=useState(25),[oldest,setOldest]=useState(false),[cached,setCached]=useState(false);
 const [opened,setOpened]=useState(false),[refresh,setRefresh]=useState(0);
 useEffect(()=>{if(!opened)return;let active=true;setLoaded(false);setError('');setLimit(25);setOldest(false);
  void (async()=>{try{
   const key='ledger-archives-v2:'+idsKey;
   if(!refresh){const saved=await readArchiveCache<LedgerArchive[]>(scope,key).catch(()=>undefined);if(saved){if(active){setArchives(saved);setLoaded(true);setCached(true);}return;}}
   const docs=await readAccountArchives(JSON.parse(idsKey) as string[],()=>active);
   const values=docs.map(d=>({...d.data(),id:d.id}) as LedgerArchive);
   await saveArchiveCache(scope,key,values).catch(()=>{});if(active){setArchives(values);setLoaded(true);setCached(false);}
  }catch(e){if(active){setError(e instanceof Error?e.message:'Please reconnect.');setLoaded(true);}}})();return()=>{active=false;};
 },[retailerId,idsKey,opened,refresh,scope]);
 const transactions=useMemo(()=>archives.flatMap(a=>a.transactions.map(t=>({...t,archiveId:a.id}))).sort((a,b)=>(oldest?1:-1)*(a.date.localeCompare(b.date)||a.row-b.row)),[archives,oldest]);
 if(!opened)return <section className="imported-history"><button className="secondary full" onClick={()=>setOpened(true)}><BookOpen size={17}/> Previous transactions</button></section>;
 return <section className="imported-history" aria-label="Previous transactions"><div className="history-heading"><h3><BookOpen size={17}/> Previous transactions <span>{transactions.length}</span></h3>{transactions.length>1&&<button className="text-button" onClick={()=>{setOldest(!oldest);setLimit(25);}}>{oldest?'Oldest first':'Newest first'}</button>}</div><button className="text-button" onClick={()=>setRefresh(n=>n+1)}>Refresh history</button><p className="history-explanation">Included in the opening balance.</p>{error?<p role="alert" className="alert">Could not load history: {error}</p>:!loaded?<p className="quiet"><RefreshCw size={14} className="spin"/> Loading ledger history…</p>:!archives.length?<p className="quiet">No previous transactions.</p>:<>{archives.map(archive=><div className="archive-summary" key={archive.id}><span>{fullDate(archive.startDate)} — {fullDate(archive.endDate)}{cached?' · Device cache':''}</span><div><span>Ledger closing balance</span><strong>Rs {money(archive.reportedClosing)}</strong></div><details><summary>Totals</summary><div><span>Total debit</span><b>Rs {money(archive.reportedDebit)}</b></div><div><span>Total credit</span><b>Rs {money(archive.reportedCredit)}</b></div></details></div>)}<div className="archive-transactions">{transactions.slice(0,limit).map(t=><article className="archive-transaction" key={t.archiveId+'-'+t.row}><span className={`activity-icon ${t.credit>0?'historical-credit':''}`}>{t.credit>0?<ArrowDownLeft size={17}/>:<ArrowUpRight size={17}/>}</span><div className="activity-body"><div className="activity-title"><strong>{t.type}</strong><div className="historical-amounts">{t.debit!==0&&<b>+ Rs {money(t.debit)}</b>}{t.credit!==0&&<b className="credit-amount">− Rs {money(t.credit)}</b>}{t.debit===0&&t.credit===0&&<b>Rs 0</b>}</div></div><p className="historical-reference">{fullDate(t.date)}{t.reference?` · ${t.reference}`:''}</p><div className="running-balance"><span>Balance after entry</span><span>Rs {money(t.balance)}</span></div></div></article>)}</div>{limit<transactions.length&&<button className="secondary full" onClick={()=>setLimit(limit+25)}><ChevronDown size={16}/> Show more ({transactions.length-limit} remaining)</button>}</>}</section>;
}
