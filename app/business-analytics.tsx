'use client';
import {useEffect,useState,type ReactNode} from 'react';
import {BarChart3,RefreshCw} from 'lucide-react';
import {money,today,daysBetween,type Entry,type Retailer} from '@/lib/ledger';
import {hasAdminPermissions} from '@/lib/account-access';
import {businessReport,personalReport} from '@/lib/business-report';
import {loadBusinessReport,loadZicProducts} from '@/lib/business-reader';
import {useAccount} from './auth-gate';
import {divide,type Source} from '@/lib/management';
import {Management,DivisionSummary,CreditImpact} from './management';
import {Bars,Lines,rs,litres} from './report-ui';
import './business-analytics.css';

type Report=ReturnType<typeof businessReport>;
function Results({r,view}:{r:Report;view:string}){
 const t=r.total,team=[...r.team],products=[...r.products].sort((a,b)=>b[1].ml-a[1].ml);
 return <>
 {r.pending>0&&<p>{r.pending} pending records excluded.</p>}
 {view==='Results'&&<>
 <div className="biz-hero"><small>Operating result · before supplier incentives</small><strong>{rs(r.result)}</strong>
 <span>{r.gross!==null&&r.net>0?(100*r.gross/r.net).toFixed(2)+'% gross margin · ':''}{t.count} approved {t.count===1?'invoice':'invoices'}</span></div>
 <article><h3>Profit &amp; loss</h3>
 {r.issues.length>0&&<p role="alert">Missing or mismatched costs for {r.issues.join(', ')}. Profit is withheld until reconciled.</p>}
 <Lines rows={[[ 'Sales after invoice discounts',t.sold],['Less returns',-t.returned],['Net sales',r.net],['FIFO cost of sales',r.issues.length?null:-r.cost],['Returned cost restored',r.issues.length?null:r.restored],['Gross result',r.gross],['Approved expenses',-r.spend],['Operating result',r.result]]}/>
 <p>Recorded by transaction date. Excludes unclassified ledger adjustments, financing principal and estimated credit notes.</p>
 <details><summary>Invoices and returns ({r.invoices.length})</summary>{r.invoices.map(e=><div className="biz-line" key={e.id}><span>{e.date} · {e.number||e.type}</span><b>{rs(e.type==='sale-return'?-e.amount:e.amount)}</b></div>)}</details>
 <details><summary>Adjustments to review ({r.adjustments.length})</summary>{r.adjustments.map(e=><div className="biz-line" key={e.id}><span>{e.date} · {e.note}</span><b>{rs(e.amount)}</b></div>)}</details>
 </article>
 <Bars title="Expenses by category" rows={[...r.categories].sort((a,b)=>b[1]-a[1])}/></>}
 {view==='Team'&&<>
 <div className="biz-hero"><small>Approved recoveries</small><strong>{rs(t.received)}</strong><span>Excludes offsets and handovers</span></div>
 <Bars title="Sales before returns" rows={team.filter(([,m])=>m.sold).map(([n,m])=>[n,m.sold])}/>
 <Bars title="Recoveries by collector" rows={team.filter(([,m])=>m.received).map(([n,m])=>[n,m.received])}/>
 <Bars title="Net litres by staff member" rows={team.filter(([,m])=>m.ml).map(([n,m])=>[n,m.ml])} format={litres}/>
 <article><h3>Team breakdown</h3><p>Customers sales default to Imran. Other sales and receipts default to the recorder. Correct team attribution in Supply → Allocate posted transactions. Returns are shown separately.</p>
 {team.map(([n,m])=><details key={n}><summary>{n} · {m.count} invoices</summary><Lines rows={[['Sales',m.sold],['Returns recorded',m.returned],['Recoveries',m.received]]}/><p>{litres(m.ml)} net · {litres(m.zic)} ZIC</p></details>)}</article></>}
 {view==='Litres'&&<>
 <div className="biz-hero"><small>Net litres sold · all brands</small><strong>{litres(t.ml)}</strong><span>{litres(t.zic)} ZIC · {litres(t.bought)} purchased across brands</span></div>
 {(r.unknown>0||r.unknownBrand>0)&&<p role="alert">Partial volume data. Some records lack a pack size or brand.</p>}
 <Bars title="ZIC movement" rows={[[ 'Purchased from all suppliers',t.zicBought],['Sold less returns',t.zic]]} format={litres}/>
 <p>Purchases and sales are separate. Neither figure establishes supplier target eligibility.</p>
 <Bars title="Net litres sold by product" rows={products.filter(([,m])=>m.ml).map(([id,m])=>[r.productNames.get(id)!,m.ml])} format={litres}/>
 <Bars title="Litres purchased by product" rows={products.filter(([,m])=>m.bought).sort((a,b)=>b[1].bought-a[1].bought).map(([id,m])=>[r.productNames.get(id)!,m.bought])} format={litres}/></>}
 </>;
}
export default function BusinessAnalytics({credit,entries=[],status,directory}:{directory:Map<string,Retailer>;credit?:ReactNode;entries?:Entry[];status?:string}){
 const {profile,scope}=useAccount();
 if(!hasAdminPermissions(profile.role))return <Personal key={scope+profile.role} entries={entries} status={status} uid={profile.uid} zic={profile.role==='zic-salesperson'}>{credit}</Personal>;
 return <Dashboard key={scope} credit={credit} history={entries} directory={directory} status={status}/>;
}
function Dashboard({credit,history,directory,status}:{credit?:ReactNode;history:Entry[];directory:Map<string,Retailer>;status?:string}){
 const [division,setDivision]=useState('Oil');
 const now=today(),start=now.slice(0,8)+'01';
 const [view,setView]=useState('Results'),[from,setFrom]=useState(start),[to,setTo]=useState(now);
 const [period,setPeriod]=useState({from:start,to:now}),[report,setReport]=useState<Source>(),[error,setError]=useState('');
 useEffect(()=>{
  let active=true;
  setReport(undefined);setError('');
  loadBusinessReport(period.from,period.to,history,directory).then(r=>{if(active)setReport(r);}).catch(e=>{if(active)setError(e.message);});
  return()=>{active=false;};
 },[period]);
 const d=report?{...report,history,directory}:undefined;
 const valid=from&&to&&from<=to&&to<=now&&daysBetween(from,to)<93;
 return <section className="biz" aria-label="Business analytics">
 <div className="biz-tabs">{['Results','Team','Litres','Targets','Stock','Customers','Cash','Supply',...(credit?['Credit']:[])].map(v=><button key={v} aria-pressed={v===view} onClick={()=>setView(v)}>{v}</button>)}</div>
 {view==='Credit'?credit:<>
 {['Results','Team','Litres','Customers'].includes(view)&&<div className="biz-tabs">{['Oil','Supply','Company'].map(s=><button key={s} aria-pressed={division===s} onClick={()=>setDivision(s)}>{s}</button>)}</div>}
 {view==='Targets'||view==='Cash'?<p>Uses the saved scheme dates or today’s balances. Refresh to update.</p>:null}
 <form onSubmit={e=>{e.preventDefault();if(valid)setPeriod({from,to});}}>
 <label>From<input required type="date" max={now} value={from} onChange={e=>setFrom(e.target.value)}/></label>
 <label>Through<input required type="date" max={now} value={to} onChange={e=>setTo(e.target.value)}/></label>
 <button disabled={!valid} className="primary"><RefreshCw size={15}/> {from===period.from&&to===period.to?'Refresh':'Apply'}</button></form>
 {!valid&&<p>Choose up to 93 days ending today or earlier.</p>}
 <div className="biz-caption"><BarChart3 size={16}/> {period.from} – {period.to} · PKR</div>
 {period.from<'2026-12-01'&&<p>Before 1 December 2026, history may be incomplete.</p>}
 {error?<p role="alert">Report unavailable. {error} Use Refresh to retry.</p>:d?<>{status!=='All changes synced'&&<p role="alert">Ledger sync incomplete. Balances and historical activity may be partial. {status}</p>}
 {['Results','Team','Litres'].includes(view)?<>
 {view==='Results'&&division==='Company'&&<DivisionSummary d={d}/>}
 <Results r={divide(d,division).report} view={view}/>{view==='Results'&&<CreditImpact d={d} division={division}/>}</>:<Management key={view+period.from+period.to} view={view} d={d} division={division} update={plans=>setReport({...d,plans})}/>}</>:<p role="status">Checking approved transactions…</p>}
 </>}</section>;
}

function Personal({entries,uid,zic,status,children}:{entries:Entry[];uid:string;zic:boolean;status?:string;children:ReactNode}){
 const [month,setMonth]=useState(today().slice(0,7)),[allowed,setAllowed]=useState<Set<string>>(),[failed,setFailed]=useState(false);
 useEffect(()=>{
  if(!zic)return;
  let active=true;
  loadZicProducts().then(ids=>{if(active)setAllowed(ids);}).catch(()=>{if(active)setFailed(true);});
  return()=>{active=false;};
 },[zic]);
 if(zic&&!allowed)return <p role="status">{failed?'Reconnect and reopen Analytics to verify ZIC products.':'Checking ZIC products…'}</p>;
 const r=personalReport(entries,uid,month,allowed);
 return <section className="biz"><label>Performance month<input type="month" required value={month} max={today().slice(0,7)} onChange={e=>{if(e.target.value)setMonth(e.target.value);}}/></label>
 <div className="biz-hero"><small>My approved {zic?'ZIC ':''}sales · before returns</small><strong>{rs(r.sales)}</strong><span>{litres([...r.volumes.values()].reduce((a,b)=>a+b,0))} sold</span></div>
 <article><h3>My approved recoveries</h3><strong>{rs(r.received)}</strong><p>Receipts recorded by you across your retailer accounts. Receipts have no brand allocation.</p><p>{status}</p></article>
 {r.unverified>0&&<p>Some item details are unavailable. Product totals may be incomplete.</p>}
 <Bars title="Litres sold by product" rows={[...r.volumes].sort((a,b)=>b[1]-a[1])} format={litres}/>
 {!zic&&children}</section>;
}
