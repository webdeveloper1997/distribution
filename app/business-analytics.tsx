'use client';
import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {BarChart3,RefreshCw,CalendarDays,ChevronDown,ReceiptText,UserRound} from 'lucide-react';
import {addDays,today,daysBetween,type Entry,type Retailer} from '@/lib/ledger';
import {hasAdminPermissions} from '@/lib/account-access';
import {canonicalRetailerId} from '@/lib/retailer-merge';
import {bookedAdjustment} from '@/lib/pnl';
import {businessReport,personalReport} from '@/lib/business-report';
import {reportGroup} from '@/lib/report-session';
import {openBusinessReport,loadZicProducts} from '@/lib/business-reader';
import {FieldSales} from './field-sales';
import RetailerCoverage from './retailer-coverage';
import {fieldAudience} from '@/lib/field-sales';
import {useAccount} from './auth-gate';
import {loadSummary} from '@/lib/summary-store';
import type {Summary} from '@/lib/analytics-summary';
import {db} from '@/lib/firebase';
import {type Source} from '@/lib/management';
import {Management,DivisionSummary,CreditImpact} from './management';
import {Bars,Lines,rs,litres} from './report-ui';
import './business-analytics.css';

type Report=ReturnType<typeof businessReport>;
type Channels={Combined:Report;Distribution:Report;Wholesale:Report};
type Channel=keyof Channels;
const choices:Channel[]=['Combined','Distribution','Wholesale'];
function Comparison({reports,select}:{reports:Channels;select:(c:Channel)=>void}){
 const rows=choices.slice(1);
 return <article className="channel-chart"><h3>Oil sales by channel</h3>
 {rows.map(name=>{
  const {net,gross}=reports[name];
  const max=Math.max(1,...rows.map(n=>Math.abs(reports[n].net)));
  return <button key={name} onClick={()=>select(name)}><span>{name} <b>{rs(net)}</b></span>
   <i><i style={{width:Math.abs(net)*100/max+'%',background:net<0?'#bc463d':undefined}}/></i>
   <span>Gross profit <b data-loss={gross!==null&&gross<0}>{rs(gross)}{gross!==null&&net>0?' · '+(gross*100/net).toFixed(1)+'%':''}</b></span>
  </button>;
 })}
 <p>Net sales after returns. Select a channel for its invoices and costs.</p></article>;
}
const amountFormat=new Intl.NumberFormat('en-PK',{minimumFractionDigits:2,maximumFractionDigits:2});
const expenseDateFormat=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const expenseAmount=(amount:number)=>'Rs. '+amountFormat.format(amount/100);
function expenseDate(value:string){
 const date=Date.parse(value+'T12:00:00Z');
 return Number.isFinite(date)?expenseDateFormat.format(date):value;
}
function ExpenseCategories({report}:{report:Report}){
 const categories=[...report.categories].sort((a,b)=>b[1]-a[1]);
 const max=categories[0]?.[1]||1;
 return <article className="expense-breakdown">
 <header><span className="expense-breakdown-icon"><ReceiptText size={20} aria-hidden="true"/></span>
 <div><h3>Expenses by category</h3><p>Approved expenses · {expenseAmount(report.spend)}</p></div></header>
 {!categories.length&&<p>No approved expenses in this period.</p>}
 {categories.map(([name,total])=>{
  const rows=report.expenseDetails.filter(row=>row.categoryName===name).sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
  return <details key={name} name="expense-category">
   <summary><span className="expense-category-heading"><strong>{name}</strong><small>{rows.length} {rows.length===1?'expense':'expenses'}</small></span>
    <b>{expenseAmount(total)}</b><ChevronDown className="expense-category-chevron" size={17} aria-hidden="true"/>
    <span className="expense-category-track" aria-hidden="true"><i style={{width:total*100/max+'%'}}/></span>
   </summary>
   <ul>{rows.map((row,index)=><li key={row.id||index}>
    <div><strong>{row.description||'Expense'}</strong><small>{[expenseDate(row.date),row.createdName].filter(Boolean).join(' · ')}</small></div>
    <b>{expenseAmount(row.amount)}</b>
   </li>)}</ul>
  </details>;
 })}
 </article>;
}
function Statement({r,split}:{r:Report;split:boolean}){
 function line(label:string,value:number|null,style=''){
  const loss=value!==null&&value<0;
  return <div className={style} data-negative={loss}><dt>{label}</dt>
   <dd>{value===null?'Under review':(loss?'−':'')+amountFormat.format(Math.abs(value)/100)}</dd></div>;
 }
 return <section className="pl-sheet" aria-label="Profit and loss statement">
 <header><h3>Profit &amp; loss</h3><span>PKR</span></header>
 <h4>Revenue</h4>
 <dl>{line('Sales after discounts',r.total.sold)}{line('Sales returns',-r.total.returned)}{line('Net sales',r.net,'pl-total')}</dl>
 <h4>Cost of goods sold</h4>
 <dl>{line('FIFO cost of sales',r.issues.length?null:-r.cost)}{line('Cost of returned goods',r.issues.length?null:r.restored)}
 {line('Gross profit',r.gross,'pl-total')}</dl>
 {!split&&<><h4>Operating expenses</h4><dl>{line('Approved expenses',-r.spend)}{line('Operating profit',r.gross===null?null:r.gross-r.spend,'pl-total')}</dl></>}
 <h4>Other gains and losses</h4>
 <dl>{line('Receivable adjustments',r.accountEffect)}
 {!split&&<>{line('Vendor adjustments',r.vendorEffect)}{line('Retailer write-offs',-r.writeOff)}{line('Confirmed incentives',r.incentives)}</>}
 {line(split?'Channel result':'Net profit / loss',r.result,'pl-result')}</dl>
 {r.issues.length>0&&<p role="alert">Missing or mismatched costs for {r.issues.join(', ')}. Profit is withheld until reconciled.</p>}
 <p>{split?'Shared expenses, vendor adjustments, write-offs and incentives appear in Combined.':'Invoice discounts are already deducted from sales. Balance-only corrections are excluded.'}</p>
 </section>;
}
function Results({r,view,channel='Combined',children}:{r:Report;view:string;channel?:Channel;children?:ReactNode}){
 const split=channel!=='Combined',adjustments=r.adjustments.filter(bookedAdjustment);
 const t=r.total,team=[...r.team],products=[...r.products].sort((a,b)=>b[1].ml-a[1].ml);
 return <>
 {r.pending>0&&<p>{r.pending} pending records excluded.</p>}
 {view==='Results'&&<>
 <div className="biz-hero"><small>{split?channel+' · channel result':'Net profit / loss'}</small><strong>{rs(r.result)}</strong>
 <span>{r.gross!==null&&r.net>0?(100*r.gross/r.net).toFixed(2)+'% gross margin · ':''}{t.count} approved {t.count===1?'invoice':'invoices'}</span>
 <div className="biz-kpis"><span>Net sales<b>{rs(r.net)}</b></span><span>{split?'Net volume':'Gross profit'}<b>{split?litres(t.ml):rs(r.gross)}</b></span></div></div>
 {children}
 <article className="pl-card"><Statement r={r} split={split}/>
 <details><summary>Invoices and returns ({r.invoices.length})</summary>{r.invoices.map(e=><div className="biz-line" key={e.id}><span>{e.date} · {e.number||e.type}</span><b>{rs(e.type==='sale-return'?-e.amount:e.amount)}</b></div>)}</details>
 {adjustments.length>0&&<details><summary>Receivable adjustments ({adjustments.length})</summary>{adjustments.map(e=><div className="biz-line" key={e.id}><span>{e.date} · {e.note}</span><b>{rs(e.amount)}</b></div>)}</details>}
 </article>
 {!split&&<ExpenseCategories report={r}/>}</>}
 {view==='Team'&&<>
 <div className="biz-hero"><small>Approved recoveries</small><strong>{rs(t.received)}</strong><span>Excludes offsets and handovers</span></div>
 <Bars title="Sales before returns" rows={team.filter(([,m])=>m.sold).map(([n,m])=>[n,m.sold])}/>
 <Bars title="Recoveries by collector" rows={team.filter(([,m])=>m.received).map(([n,m])=>[n,m.received])}/>
 <Bars title="Net litres by staff member" rows={team.filter(([,m])=>m.ml).map(([n,m])=>[n,m.ml])} format={litres}/>
 <article><h3>Team breakdown</h3><p>Customers sales default to Imran. Other sales and receipts default to the recorder. Returns are shown separately.</p>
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
export default function BusinessAnalytics({credit,entries=[],status,directory,loaded}:{loaded:boolean;directory:Map<string,Retailer>;credit?:ReactNode;entries?:Entry[];status?:string}){
 const {profile,scope}=useAccount();
 if(!hasAdminPermissions(profile.role))return <Personal key={scope+profile.role} entries={entries} directory={directory} status={status} loaded={loaded} uid={profile.uid} zic={profile.role==='zic-salesperson'}>{credit}</Personal>;
 return <Dashboard key={scope+profile.role} credit={credit} history={entries} directory={directory} status={status} loaded={loaded}/>;
}
function Dashboard({credit,history,directory,status,loaded}:{loaded:boolean;credit?:ReactNode;history:Entry[];directory:Map<string,Retailer>;status?:string}){
 const {profile}=useAccount();
 const [channel,setChannel]=useState<Channel>('Combined'),[editing,edit]=useState(false);
 const [division,setDivision]=useState<'Oil'|'Supply'|'Company'>('Oil');
 const now=today(),start=now.slice(0,8)+'01';
 const [view,setView]=useState('Results'),[from,setFrom]=useState(start),[to,setTo]=useState(now);
 const [period,setPeriod]=useState({from:start,to:now,force:false});
 const [revision,refresh]=useState(0);
 const refreshed=useRef<typeof period|null>(null);
 const session=useMemo(()=>openBusinessReport(period.from,period.to),[period]);
 const group=['Results','Team','Litres'].includes(view)?'Summary':reportGroup(view);
 const synced=status==='All changes synced';
 const signal=group==='Summary'?history:null;
 const [result,setResult]=useState<{session:typeof session;group:string;report?:Source;summary?:Summary;checked?:string;mode?:string;error?:string}>();
 useEffect(()=>{
  if(group!=='Summary')return;
  const check=()=>{if(document.visibilityState==='visible')refresh(n=>n+1);};
  document.addEventListener('visibilitychange',check);
  return()=>document.removeEventListener('visibilitychange',check);
 },[group]);
 useEffect(()=>{
  if(group==='Credit')return;
  if(group==='Summary'&&!synced){
   setResult(undefined);
   return;
  }
  let active=true;
  const force=period.force&&refreshed.current!==period;
  const request=group==='Summary'
   ?loadSummary(db,{...period,history,directory,uid:profile.uid,admin:profile.role==='admin',force}).then(({summary,mode})=>({
    summary,mode,checked:new Date().toLocaleTimeString('en-GB',{timeZone:'Asia/Karachi',hour:'2-digit',minute:'2-digit'})
   }))
   :session.load(group,history,directory).then(report=>({report}));
  request.then(data=>{
   if(active){
    if(group==='Summary')refreshed.current=period;
    setResult({session,group,...data});
   }
  }).catch(e=>{if(active)setResult({session,group,error:e.message});});
  return()=>{active=false;};
 },[session,group,signal,group==='Summary'&&synced,revision]);
 const current=result?.session===session&&result.group===group?result:undefined;
 const error=current?.error,summary=current?.summary;
 const d=current?.report?session.current({...current.report,history,directory}):undefined;
 const valid=from&&to&&from<=to&&to<=now&&daysBetween(from,to)<93;
 const channels=summary&&division==='Oil'&&view==='Results'?{Combined:summary.Oil,Distribution:summary.Distribution,Wholesale:summary.Wholesale}:null;
 const label=(date:string)=>new Date(date+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'2-digit',timeZone:'UTC'});
 return <section className="biz" aria-label="Business analytics">
 <div className="biz-toolbar">
 <label className="biz-picker"><BarChart3 size={19}/><select aria-label="Analytics report" value={view} onChange={e=>setView(e.target.value)}>
 {['Results','Team','Litres','Targets','Stock','Customers','Cash',...(credit?['Credit']:[])].map(v=><option key={v}>{v}</option>)}</select><ChevronDown size={16}/></label>
 <button className="biz-range" aria-expanded={editing} onClick={()=>edit(!editing)}><CalendarDays size={16}/>{label(period.from)} – {label(period.to)}</button>
 </div>
 {editing&&<article className="biz-dates"><div className="biz-tabs">{[['Today',now],['Last 7 days',addDays(now,-6)],['This month',start]].map(([name,date])=><button key={name} onClick={()=>{setFrom(date);setTo(now);setPeriod({from:date,to:now,force:false});edit(false);}}>{name}</button>)}</div>
 <form onSubmit={e=>{e.preventDefault();if(valid){setPeriod({from,to,force:from===period.from&&to===period.to});edit(false);}}}>
 <label>From<input required type="date" max={now} value={from} onChange={e=>setFrom(e.target.value)}/></label>
 <label>Through<input required type="date" max={now} value={to} onChange={e=>setTo(e.target.value)}/></label>
 <button disabled={!valid} className="primary"><RefreshCw size={15}/> {from===period.from&&to===period.to?'Refresh':'Apply'}</button></form>
 {!valid&&<p>Choose up to 93 days ending today or earlier.</p>}
 </article>}
 <RetailerCoverage entries={history} directory={directory} from={period.from} to={period.to} ready={loaded&&synced}/>
 {view==='Credit'?credit:<>
 {['Results','Team','Litres','Customers'].includes(view)&&<div className="biz-tabs" role="group" aria-label="Business">{(['Oil','Supply','Company'] as const).map(s=><button key={s} aria-pressed={division===s} onClick={()=>setDivision(s)}>{s}</button>)}</div>}
 {division==='Oil'&&view==='Results'&&<div className="biz-channels" role="group" aria-label="Oil channel">{choices.map(c=><button key={c} aria-pressed={channel===c} onClick={()=>setChannel(c)}>{c}</button>)}</div>}
 {view==='Targets'||view==='Cash'?<p>Uses the saved scheme dates or today’s balances. Open the date range to refresh.</p>:null}
 {period.from<'2026-12-01'&&<p>Before 1 December 2026, history may be incomplete.</p>}
 {group==='Summary'&&!synced?<p role="status">Waiting for a complete ledger before calculating results. {status}</p>:error?<p role="alert">Report unavailable. {error} Use Refresh to retry.</p>:summary||d?<>{status!=='All changes synced'&&<p role="alert">Ledger sync incomplete. Balances and historical activity may be partial. {status}</p>}
 {summary?<>
 <p className="summary-time">{current?.mode==='stored'?'Verified saved report':'Calculated from records'} · {current?.checked} PKT</p>
 {view==='Results'&&division==='Company'&&<DivisionSummary summary={summary}/>}
 <Results r={channels?channels[channel]:summary[division]} view={view} channel={channels?channel:'Combined'}>
 {channels&&channel==='Combined'&&<Comparison reports={channels} select={setChannel}/>}</Results>
 {view==='Results'&&(!channels||channel==='Combined')&&<CreditImpact summary={summary} division={division}/>}</>:d&&<Management key={view+period.from+period.to} view={view} d={d} division={division} update={plans=>{
  session.update(plans);
  setResult(prev=>prev?.session===session?{...prev}:prev);
 }}/>}</>:<p role="status">Checking approved transactions…</p>}
 </>}</section>;
}

function Personal({entries,directory,uid,zic,status,loaded,children}:{loaded:boolean;entries:Entry[];directory:Map<string,Retailer>;uid:string;zic:boolean;status?:string;children:ReactNode}){
 const {profile}=useAccount(),audience=fieldAudience(profile.role,profile.name);
 const [team,showTeam]=useState(false);
 const [month,setMonth]=useState(today().slice(0,7)),[allowed,setAllowed]=useState<Set<string>>(),[failed,setFailed]=useState(false);
 useEffect(()=>{
  if(!zic)return;
  let active=true;
  loadZicProducts().then(ids=>{if(active)setAllowed(ids);}).catch(()=>{if(active)setFailed(true);});
  return()=>{active=false;};
 },[zic]);
 const r=personalReport(entries.filter(e=>!directory.get(canonicalRetailerId(e.retailerId,directory))?.deletedAt),uid,month,allowed);
 const now=today(),monthEnd=addDays(addDays(month+'-01',32).slice(0,8)+'01',-1);
 return <section className="biz"><label className="biz-month"><UserRound size={18}/>{zic?'ZIC performance':team?'Oil performance':'My performance'}<input aria-label="Performance month" type="month" required value={month} max={today().slice(0,7)} onChange={e=>{if(e.target.value)setMonth(e.target.value);}}/></label>
 <RetailerCoverage entries={entries} directory={directory} from={month+'-01'} to={now<monthEnd?now:monthEnd} ready={loaded&&status==='All changes synced'}/>
 {audience&&<div className="biz-tabs" role="group" aria-label="Sales coverage"><button aria-pressed={!team} onClick={()=>showTeam(false)}>My performance</button><button aria-pressed={team} onClick={()=>showTeam(true)}>{zic?'All ZIC sales':'All Oil sales'}</button></div>}
 {team&&audience?<FieldSales key={audience+month} audience={audience} month={month}/>:zic&&!allowed?<p role="status">{failed?'Reconnect and reopen Analytics to verify ZIC products.':'Checking ZIC products…'}</p>:<>
 <div className="biz-hero"><small>My approved {zic?'ZIC ':''}sales · before returns</small><strong>{rs(r.sales)}</strong><span>{litres([...r.volumes.values()].reduce((a,b)=>a+b,0))} sold</span></div>
 <article><h3>My approved recoveries</h3><strong>{rs(r.received)}</strong><p>Receipts recorded by you across your retailer accounts. Receipts have no brand allocation.</p><p>{status}</p></article>
 {r.unverified>0&&<p>Some item details are unavailable. Product totals may be incomplete.</p>}
 <Bars title="Litres sold by product" rows={[...r.volumes].sort((a,b)=>b[1]-a[1])} format={litres}/>
 </>}{!zic&&children}</section>;
}
