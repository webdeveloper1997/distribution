'use client';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {usePreview} from './transaction-approvals';
import {useAccount} from './auth-gate';
import {savePlan} from '@/lib/business-reader';
import type {Summary} from '@/lib/analytics-summary';
import {quarterSchedule} from '@/lib/pnl';
import {activeSource,allocations,capital,divide,incentive,insights,terms,type Plan,type Saved,type Scheme,type Source} from '@/lib/management';
import {daysBetween,money} from '@/lib/ledger';
import {Bars,Lines,litres,rs} from './report-ui';

type PickList=[string,string][];
type Editor={d:Source;admin:boolean;save:(id:string,p:Plan)=>Promise<boolean>};
function Select({label,value,options,set}:{label:string;value:string;options:PickList;set:(v:string)=>void}){
 return <label className="biz-field">{label}<select aria-label={label} value={value} onChange={e=>set(e.target.value)}>{options.map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label>;
}
function Field({label,value,set,date=false}:{label:string;value:string;set:(v:string)=>void;date?:boolean}){
 return <label className="biz-field">{label}<input type={date?'date':'text'} value={value} onChange={e=>set(e.target.value)}/></label>;
}
function Amount({label,value,set,scale=100}:{label:string;value:number|null;set:(n:number)=>void;scale?:number}){
 return <label className="biz-field">{label}<input type="number" step={1/scale} min="0" inputMode="decimal" value={value===null||!Number.isFinite(value)?'':value/scale} onChange={e=>set(e.target.value===''?NaN:Math.round(Number(e.target.value)*scale))}/></label>;
}
function Action({children,run}:{children:ReactNode;run:()=>void}){
 return <button className="biz-action" type="button" onClick={run}>{children}</button>;
}
function Table({heads,rows}:{heads:string[];rows:ReactNode[][]}){
 const ref=useRef<HTMLDivElement>(null);
 const [overflow,show]=useState(false);
 useEffect(()=>{
  const el=ref.current;
  if(!el)return;
  const check=()=>show(el.scrollWidth>el.clientWidth+1);
  check();
  const observer=new ResizeObserver(check);observer.observe(el);
  return()=>observer.disconnect();
 },[rows]);
 return rows.length?<>{overflow&&<p>Scroll sideways for more columns →</p>}<div ref={ref} className="biz-table" tabIndex={0}><table><thead><tr>{heads.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={i}>{r.map((v,j)=><td key={j} data-label={heads[j]}>{v}</td>)}</tr>)}</tbody></table></div></>:<p>No matching records.</p>;
}
const newId=(type:Plan['type'])=>(type==='scheme'||type==='claim'?'admin-':'op-')+type+'-'+crypto.randomUUID();
const options=(list:string[]):PickList=>list.map(s=>[s,s]);
const vendorOptions=(d:Source):PickList=>[['','Choose vendor'],...d.vendors.map(v=>[v.id,v.name] as [string,string])];
function Targets({d,save,admin}:Editor){
 const schemes=d.plans.flatMap(r=>r.plan.type==='scheme'?[{id:r.id,s:r.plan.terms}]:[]).sort((a,b)=>b.s.from.localeCompare(a.s.from));
 const [selected,select]=useState(schemes[0]?.id||'');
 const saved=schemes.find(x=>x.id===selected);
 const [editing,setEditing]=useState(false);
 const [claimId,setClaimId]=useState('');
 const claims=d.plans.flatMap(r=>r.plan.type==='claim'?[{id:r.id,c:r.plan}]:[]);
 const claim=claims.find(x=>x.id===claimId);
 const [claimOpen,setClaimOpen]=useState(false);
 return <>
 <article><h3>ZIC · quarterly agreements</h3>
 <Select label="Saved scheme" options={[[ '', 'New scheme'],...schemes.map(x=>[x.id,x.s.title] as [string,string])]} value={selected} set={id=>{select(id);setEditing(false);}}/>
 {admin&&<Action run={()=>setEditing(!editing)}>{editing?'Cancel edits':saved?'Edit scheme':'Set up quarter'}</Action>}
 {!saved&&!editing&&<p>Enter the supplier’s exact target and eligibility dates before recognising any benefit.</p>}
 </article>
 {(saved||editing)&&<SchemePanel key={selected+String(editing)} d={d} existing={saved?.s} edit={editing} submit={async s=>{
  if(schemes.some(x=>x.id!==selected&&x.s.vendor===s.vendor&&s.from<=x.s.to&&x.s.from<=s.to)){alert('This vendor already has a scheme covering these dates.');return;}
  const id=selected||newId('scheme');
  if(await save(id,{type:'scheme',terms:s})){select(id);setEditing(false);}
 }}/>}
 <article><h3>Prior credit notes</h3><p>Opening claims stay outside current profit and available cash. Reconcile against the vendor ledger before adding one.</p>
 {claims.map(({id,c})=><details key={id}><summary>{c.title} · {rs(c.due-c.issued)} awaiting issue</summary>
 <p>{d.vendors.find(v=>v.id===c.vendor)?.name}</p><Lines rows={[[ 'Original claim',c.due],['Issued',c.issued],['Redeemed',c.used],['Available',c.issued-c.used]]}/>
 {admin&&<Action run={()=>{setClaimId(id);setClaimOpen(true);}}>Update</Action>}</details>)}
 {admin&&<Action run={()=>{setClaimId('');setClaimOpen(true);}}>Add prior claim</Action>}
 {admin&&claimOpen&&<Claim key={claimId} d={d} initial={claim?.c} submit={async c=>{if(await save(claimId||newId('claim'),c))setClaimOpen(false);}}/>}
 </article></>;
}
type Prior=Extract<Plan,{type:'claim'}>;
function Claim({d,initial,submit}:{d:Source;initial?:Prior;submit:(c:Prior)=>void}){
 const [c,change]=useState<Prior>(initial||{type:'claim',vendor:'',title:'',due:0,issued:0,used:0});
 return <><div className="biz-fields">
 <Select label="Supplier" value={c.vendor} set={vendor=>change({...c,vendor})} options={vendorOptions(d)}/>
 <Field label="Quarter / reference" value={c.title} set={title=>change({...c,title})}/>
 <Amount label="Claim (Rs)" value={c.due} set={due=>change({...c,due})}/>
 <Amount label="Issued (Rs)" value={c.issued} set={issued=>change({...c,issued})}/>
 <Amount label="Redeemed (Rs)" value={c.used} set={used=>change({...c,used})}/>
 </div><Action run={()=>submit(c)}>Save credit note</Action></>;
}
function SchemePanel({d,existing,edit,submit}:{d:Source;existing?:Scheme;edit:boolean;submit:(s:Scheme)=>void}){
 const [s,change]=useState<Scheme>(existing||{title:'',vendor:d.vendors.find(v=>/al[ -]?ghani/i.test(v.name))?.id||'',from:d.from,to:d.to,target:0,extra:null,basis:'Purchases',rates:[],exclude:[],bonusOnlyRated:false,carry:0,carryCredit:0,confirmed:null,used:0,reference:''});
 const set=(patch:Partial<Scheme>)=>change({...s,...patch});
 const products=d.stock.filter(p=>p.brandId==='zic').sort((a,b)=>a.name.localeCompare(b.name));
 const items:PickList=products.map(p=>[p.id,p.name]);
 const r=incentive(d,s),valid=terms.safeParse(s);
 const known=r.scenario(s.extra??0),earned=r.gap===0?known:0;
 return <>
 {edit&&<article><h3>Agreement settings</h3><div className="biz-fields">
 <Field label="Quarter name" value={s.title} set={title=>set({title})}/>
 <Select label="Supplier" value={s.vendor} options={vendorOptions(d)} set={vendor=>set({vendor})}/>
 <Field date label="Start" value={s.from} set={from=>set({from})}/><Field date label="Deadline" value={s.to} set={to=>set({to})}/>
 <Select label="Target based on" options={options(['Purchases','Sales'])} value={s.basis} set={basis=>set({basis:basis as Scheme['basis']})}/>
 <Amount label="Target litres" scale={1000} value={s.target} set={target=>set({target})}/>
 <Amount label="Missing earlier litres only" scale={1000} value={s.carry} set={carry=>set({carry})}/>
 <Amount label="Earlier product credit (Rs)" value={s.carryCredit} set={carryCredit=>set({carryCredit})}/>
 <Amount label="Extra Rs/L · blank if pending" value={s.extra} set={v=>set({extra:Number.isNaN(v)?null:v})}/>
 <Select label="Extra applies to" options={[[ 'all','All eligible litres'],['rated','Rate sheet litres only']]} value={s.bonusOnlyRated?'rated':'all'} set={v=>set({bonusOnlyRated:v==='rated'})}/>
 </div>
 <p>Only add volume missing from the ledger. Earlier litres receive the extra rate only in all-litres mode.</p>
 <details><summary>Exclude products from the target ({s.exclude.length})</summary>{items.map(([id,name])=><label key={id} className="biz-tick"><input type="checkbox" checked={s.exclude.includes(id)} onChange={e=>set({exclude:e.target.checked?[...s.exclude,id]:s.exclude.filter(x=>x!==id)})}/>{name}</label>)}</details>
 <h4>Product rates by pack and date</h4>
 {s.rates.map((rate,i)=>{
  const patch=(value:Partial<typeof rate>)=>set({rates:s.rates.map((x,j)=>i===j?{...x,...value}:x)});
  return <div className="biz-fields" key={i}>
  <Select label="ZIC product / pack" options={items} value={rate.product} set={product=>patch({product})}/>
  <Amount label="Rs per litre" value={rate.price} set={price=>patch({price})}/>
  <Field date label="Effective from" value={rate.from} set={from=>patch({from})}/>
  <Field date label="Through" value={rate.to} set={to=>patch({to})}/>
  <Action run={()=>set({rates:s.rates.filter((_,j)=>i!==j)})}>Remove rate</Action></div>;
 })}
 <Action run={()=>set({rates:[...s.rates,{product:products[0]?.id||'',from:s.from,to:s.to,price:0}]})}>Add rate</Action>
 <div className="biz-fields">
 <Amount label="Confirmed credit · Rs or blank" value={s.confirmed} set={v=>set({confirmed:Number.isNaN(v)?null:v})}/>
 <Select label="Recognize confirmed credit in P&L" value={s.pnlTiming??'end'} options={[['end','Full credit on the quarter deadline'],['monthly','Equal shares across three months']]} set={v=>set({pnlTiming:v==='monthly'?'monthly':'end'})}/>
 <Amount label="Redeemed (Rs)" value={s.used} set={used=>set({used})}/>
 <Field label="Statement reference / notes" value={s.reference} set={reference=>set({reference})}/>
 </div>
 {!valid.success?<p role="alert">{valid.error.issues[0].message}</p>:<Action run={()=>submit(s)}>Save agreement</Action>}
 </article>}
 {valid.success&&<>
 <div className="biz-hero"><small>{s.title} · {s.basis} · {s.from} – {s.to}</small><strong>{litres(r.volume)} / {litres(s.target)}</strong>
 <progress max={s.target} value={Math.max(0,r.volume)}/><span>{(100*r.volume/s.target).toFixed(1)}% · {litres(r.gap)} remaining · {r.days?litres(Math.ceil(r.gap/r.days))+' per day':'Period closed'}</span></div>
 <article><h3>{d.vendors.find(v=>v.id===s.vendor)?.name} · company credit</h3>
 <p>{s.basis==='Sales'?'All eligible ZIC sales less returns by transaction date, regardless of vendor.':'ZIC purchases from the selected supplier only.'} Supply transactions are excluded. {r.missing>0?'Some volumes are unverified.':''}</p>
 <Lines rows={[[ 'Product waiver at 100%',r.base],['Conditional at current volume',known],['Estimated after threshold',earned],['Confirmed by supplier',s.confirmed],['Redeemed',s.used],['Unused confirmed credit',s.confirmed===null?null:s.confirmed-s.used]]}/>
 <p>{s.extra===null?'Extra rate pending, modelled at zero.':'Extra rate '+rs(s.extra)+'/L.'} {s.reference} Only confirmed credit affects Oil and Company profit. Redemption does not add income again.</p>
 {!!s.confirmed&&<><h3>Recognition dates</h3><Lines rows={quarterSchedule(s).map(x=>[x.date,x.amount])}/></>}
 <details><summary>Product volumes and potential credits</summary><Table heads={['Product','Volume','Rs']} rows={[...r.rows].map(([id,x])=>[d.catalog.get(id)?.name,litres(x.ml),money(Math.round(x.credit/1000))])}/></details>
 </article>
 <Bars title="If target is achieved · extra Rs/L" rows={[0,10,20].map(n=>['Rs. '+n,r.scenario(n*100)])}/>
 <Simulator gap={r.gap} unlocked={known} purchase={s.basis==='Purchases'}/>
 </>}
 </>;
}
function Simulator({gap,unlocked,purchase}:{gap:number;unlocked:number;purchase:boolean}){
 const [v,set]=useState([0,0,0,0,0,0,0]);
 const [cost,sale,later,fees,holding,volume,benefit]=v;
 const incremental=gap>0&&volume>=gap?unlocked:0;
 return <article><details><summary>Compare a wholesale deal with holding stock</summary>
 <p>Enter total rupees. Use zero qualifying litres if this deal does not move the supplier target. Use zero new credit if already included above.</p>
 <div className="biz-fields">{['Stock cost','Sell now','Sell later','Selling costs now','Later costs incl. financing','New qualifying litres','New credit if target met'].map((label,i)=><Amount key={label} label={label} scale={i===5?1000:100} value={v[i]} set={n=>set(v.map((x,j)=>i===j?n:x))}/>)}</div>
 {v.every(n=>n>=0)&&<Lines rows={[[ 'Sell without incentive',sale-cost-fees],['Existing credit unlocked by deal',incremental],['Sell with incremental credit',sale-cost-fees+incremental+(volume>=gap?benefit:0)],['Hold at expected price',later-cost-holding+(purchase&&volume>=gap?incremental+benefit:0)],['Skip new purchase',0]]}/>}
 <p>Holding assumes the same purchase now and a later sale after the deadline. Only a purchase target gives both options the same credit.</p>
 </details></article>;
}

function Portfolio({d,view,division}:{d:Source;view:string;division:string}){
 const [search,setSearch]=useState(''),[filter,setFilter]=useState('All'),[lead,setLead]=useState(14);
 const {stock,customers}=insights(view==='Stock'?d:divide(d,division).input);
 const match=(name:string)=>name.toLowerCase().includes(search.trim().toLowerCase());
 const find=<Field label="Search" value={search} set={setSearch}/>;
 if(view==='Stock'){
  const all=stock.filter(p=>p.pieces>0),sum=(a:typeof stock)=>a.reduce((t,p)=>t+(p.value??0),0);
  const slow=all.filter(p=>!p.last||daysBetween(p.last,d.now)>=30);
  const list=stock.filter(p=>match(p.name+' '+p.brand)&&(filter==='All'||(filter==='No sale in 30 days'?slow.includes(p):filter==='TAXX'?/taxx/i.test(p.brand+' '+p.name):p.cover!==null&&p.cover<lead))).sort((a,b)=>(b.value||0)-(a.value||0));
  return <>
  <div className="biz-hero"><small>Current stock · all businesses · {d.now}</small><strong>{rs(sum(all))}</strong><span>{slow.length} items without recorded sales in 30 days · {rs(sum(slow))}</span></div>
  <article><h3>Stock cover and replenishment</h3><p>Cover uses ordinary units sold during the selected dates, excluding wholesale. Last sale uses available history. Newly acquired items may lack sales history. {all.filter(p=>p.value===null).length} items without confirmed cost excluded from value.</p>
  <div className="biz-fields">{find}<Select label="Show" options={options(['All','No sale in 30 days','Low cover','TAXX'])} value={filter} set={setFilter}/><Amount label="Desired days of stock" scale={1} value={lead} set={setLead}/></div>
  <Table heads={['Product','Pieces','Stock Rs','Net sold','Gross Rs','Last sale','Days left','Order pcs']} rows={list.map(p=>[p.name,p.pieces,p.value===null?'Review':money(p.value),p.net,p.gross===null?'Review':money(p.gross),p.last||'Unknown',p.cover===null?'—':p.cover.toFixed(1),/taxx/i.test(p.brand+' '+p.name)?'Clearance':!p.sold||!Number.isFinite(lead)?'—':Math.max(0,Math.ceil(p.sold*lead/(1+daysBetween(d.from,d.to)))-p.pieces)])}/>
  </article><Bars title="Largest stock investments" rows={list.filter(p=>p.value).slice(0,8).map(p=>[p.name,p.value!])}/></>;
 }

 const list=customers.filter(c=>match(c.name)&&(filter==='Pending'?c.pendingDelta!==0:filter==='Overdue'?c.overdue>0:filter==='Loss'?(c.profit??0)<0:!!(c.sales||c.recovery||c.balance||c.pendingDelta))).sort((a,b)=>b.sales-a.sales);
 return <><article><h3>Customer contribution</h3>
 <p>Sales less returns and FIFO cost for {division}. Balances and overdue amounts use the full shared ledger today, including advances, offsets and merged accounts. Opening ages are estimates.</p>
 <p>Confirmed balances exclude pending transactions. The pending column shows their effect on the account screen.</p>
 <div className="biz-fields">{find}<Select label="Show" value={filter} set={setFilter} options={options(['All','Pending','Overdue','Loss'])}/></div>
 <Table heads={['Customer','Sales','Gross profit','Margin','Collected','Confirmed','Pending ±','Overdue']} rows={list.map(c=>[c.name,money(c.sales),c.profit===null?'Review':money(c.profit),c.profit===null||c.sales<=0?'—':(100*c.profit/c.sales).toFixed(1)+'%',money(c.recovery),money(c.balance),money(c.pendingDelta),money(c.overdue)])}/>
 </article><Bars title="Largest gains and losses" rows={list.filter(c=>c.profit).sort((a,b)=>Math.abs(b.profit!)-Math.abs(a.profit!)).slice(0,8).map(c=>[c.name,c.profit!])}/>
 <Bars title="Largest overdue balances" rows={list.filter(c=>c.overdue>0).sort((a,b)=>b.overdue-a.overdue).slice(0,8).map(c=>[c.name,c.overdue])}/></>;
}

type Flow=Extract<Plan,{type:'flow'}>;
function Cash({d,save}:Editor){
 const pending=usePreview().vendors;
 const direction=(amount:number)=>amount===0?'Settled':rs(Math.abs(amount))+(amount<0?' advance':' payable');
 const {customers,stock}=insights(d),worth=stock.reduce((a,p)=>a+(p.value||0),0),c=capital(d,customers,worth);
 const initial:Flow={type:'flow',title:'',date:d.now,direction:'Out',amount:0,certain:true,closed:false};
 const [f,set]=useState(initial),[id,edit]=useState('');
 const flows=d.plans.flatMap(r=>r.plan.type==='flow'?[{id:r.id,f:r.plan}]:[]).sort((a,b)=>a.f.date.localeCompare(b.f.date));
 return <>
 <div className="biz-hero"><small>Company · posted cash and banks today</small><strong>{rs(d.cash)}</strong><span>Trade working capital including cash · {rs(c.working)}</span></div>
 <article><h3>Working capital</h3>
 <Lines rows={[[ 'Cash and banks',d.cash],['Receivables',c.receivable],['Priced inventory',worth],['Supplier advances',c.prepaid],['Vendor payables',-c.payable],['Customer advances',-c.advances]]}/>
 <p>Excludes private assets, unpriced stock, credit notes and financing. Trade balances include verified openings. Bank maturities are included in the forecast below.</p></article>
 <article><details><summary>Vendor balances</summary>
 <p>Working capital uses confirmed balances. The last column includes pending accountant transactions.</p>
 <Table heads={['Vendor','Confirmed','Including pending']} rows={d.vendors.filter(v=>v.balancePaisa||pending.get(v.id)).map(v=>[v.name,direction(v.balancePaisa),direction(v.balancePaisa+(pending.get(v.id)??0))])}/>
 </details></article>
 <article><h3>Cash forecast · from {d.now}</h3>
 <Table heads={['Days','Firm in','Out','Conservative','With likely receipts']} rows={c.forecast.map(x=>[x.days,money(x.incoming),money(x.outgoing),money(x.closing),money(x.closing+x.likely)])}/>
 <p>Cumulative open plans including overdue items and dated outstanding bank facilities. Enter planned customer receipts, vendor payments, salaries and rent below. Avoid duplicating bank maturities. Close plans once posted.</p>
 {d.bank.filter(b=>b.outstandingPaisa>0).map((b,i)=><div className="biz-line" key={i}>{b.name} · {b.maturityDate||'Unscheduled'}<b>{rs(b.outstandingPaisa)}</b></div>)}
 <p>{flows.filter(x=>!x.f.closed).length} open forecasts. Unscheduled obligations are excluded.</p>
 </article>
 <Bars title="Projected cash · conservative" rows={c.forecast.map(x=>[x.days+' days',x.closing])}/>
 <article><h3>{id?'Update forecast':'Plan a receipt or payment'}</h3>
 <div className="biz-fields">
 <Field label="Reference" value={f.title} set={title=>set({...f,title})}/>
 <Field date label="Expected date" value={f.date} set={date=>set({...f,date})}/>
 <Amount label="Amount (Rs)" value={f.amount} set={amount=>set({...f,amount})}/>
 <Select label="Flow" value={f.direction==='Out'?'Payment':f.certain?'Firm receipt':'Likely receipt'} options={options(['Payment','Firm receipt','Likely receipt'])} set={v=>set({...f,direction:v==='Payment'?'Out':'In',certain:v!=='Likely receipt'})}/>
 </div>
 <Action run={async()=>{if(await save(id||newId('flow'),f)){set(initial);edit('');}}}>Save forecast</Action>
 {id&&<Action run={()=>{edit('');set(initial);}}>Cancel</Action>}
 {flows.map(({id:key,f:x})=><details key={key}><summary>{x.date} · {x.title} · {x.direction} {rs(x.amount)} {x.closed?' · Closed':''}</summary>
 <Action run={()=>{edit(key);set(x);}}>Edit</Action><Action run={()=>{if(id===key){edit('');set(initial);}void save(key,{...x,closed:!x.closed});}}>{x.closed?'Reopen':'Mark settled'}</Action></details>)}
 </article></>;
}

export function DivisionSummary(props:{d:Source}|{summary:Summary}){
 return <article><h3>Business comparison</h3><Table heads={['Division','Net sales','Gross','Expenses','Result']} rows={(['Oil','Supply','Company'] as const).map(n=>{
  const r='summary' in props?props.summary[n]:divide(props.d,n).report;return [n,money(r.net),r.gross===null?'Review':money(r.gross),money(r.spend),r.result===null?'Review':money(r.result)];
 })}/><p>Unassigned transactions default to Oil. The company counts each transaction once.</p></article>;
}
type Job=Extract<Plan,{type:'order'}>;
function Supply({d,save}:Editor){
 const orders=d.plans.flatMap(r=>r.plan.type==='order'?[{id:r.id,j:r.plan}]:[]);
 const parties:PickList=[...d.directory.values()].filter(r=>!r.mergedInto&&!r.deletedAt).map(r=>[r.id,r.name]);
 const [party,setParty]=useState(''),[orderId,choose]=useState('');
 const tag=d.plans.find(x=>x.id==='op-party-'+party)?.plan;
 const blank:Job={type:'order',date:d.now,customer:'',vendor:'',title:''};
 const [job,setJob]=useState(blank);
 const [query,search]=useState(''),[kind,filter]=useState('All');
 const tags=allocations(d.plans);
 const records=[
  ...d.entries.filter(e=>e.status==='approved'&&['sale','sale-return','cash-sale','recovery','adjustment'].includes(e.type)).map(e=>({key:'e'+e.id,date:e.date,caption:e.type+' · '+(e.number||e.id)+' · '+(d.directory.get(e.retailerId)?.name||''),amount:e.amount,wholesale:d.customers.has(e.retailerId)})),
  ...d.purchases.filter(p=>p.date>=d.from&&p.date<=d.to&&['payment','purchase','adjustment'].includes(p.kind)).map(p=>({key:'v'+p.id,date:p.date,caption:p.kind+' · '+(p.number||p.id)+' · '+(d.vendors.find(v=>v.id===p.vendorId)?.name||'Vendor'),amount:p.amount,wholesale:false})),
  ...d.expenses.filter(e=>e.status==='approved').map(x=>({key:'x'+x.id,date:x.date,caption:x.categoryName+(x.description?' · '+x.description:''),amount:x.amount,wholesale:false}))
 ].sort((a,b)=>b.date.localeCompare(a.date));
 const [limit,more]=useState(25);
 const list=records.filter(x=>(kind==='All'||(tags.get(x.key)?.line||'Oil')===kind)&&(x.caption+' '+x.date).toLowerCase().includes(query.toLowerCase()));
 return <>
 <DivisionSummary d={d}/>
 <article><h3>Customer and vendor tags</h3>
 <Select label="Party" value={party} set={setParty} options={[[ '', 'Select party'],...parties.map(([id,n])=>['c'+id,'Customer · '+n] as [string,string]),...d.vendors.map(v=>['v'+v.id,'Vendor · '+v.name] as [string,string])]}/>
 {party&&<><p>Current tag · {tag?.type==='party'?tag.line:'Oil'}</p>{(['Oil','Supply','Both'] as const).map(line=><Action key={line} run={()=>save('op-party-'+party,{type:'party',line})}>{line}</Action>)}</>}
 <p>Tags describe the party. Assign posted transactions below so changing a tag never moves historical profit.</p></article>
 <article><h3>Supply orders</h3>
 {!orders.length&&<p>No orders yet. Add the parties in Customers or Vendors first.</p>}
 <div className="biz-fields">
 <Field label="Order reference" value={job.title} set={title=>setJob({...job,title})}/>
 <Field date label="Order date" value={job.date} set={date=>setJob({...job,date})}/>
 <Select label="Customer" value={job.customer} set={customer=>setJob({...job,customer})} options={[[ '', 'Choose customer'],...parties]}/>
 <Select label="Vendor" value={job.vendor} set={vendor=>setJob({...job,vendor})} options={vendorOptions(d)}/>
 </div>
 <Action run={async()=>{if(await save(orderId||newId('order'),job)){choose('');setJob(blank);}}}>{orderId?'Update order':'Create order'}</Action>
 {orderId&&<Action run={()=>{choose('');setJob(blank);}}>Cancel</Action>}
 {orders.map(({id,j})=>{
  const {input,report:r}=divide(d,id);
  return <details key={id}><summary>{j.title} · {j.date} · {rs(r.result)}</summary>
  <p>{d.directory.get(j.customer)?.name} · {d.vendors.find(v=>v.id===j.vendor)?.name} · selected period</p>
  <Lines rows={[[ 'Purchases',input.purchases.filter(p=>p.kind==='purchase').reduce((a,p)=>a+p.amount,0)],['Net sales',r.net],['FIFO gross profit',r.gross],['Expenses',r.spend],['Result',r.result],['Recoveries',r.total.received],['Vendor payments',d.purchases.filter(p=>p.date>=d.from&&p.date<=d.to&&tags.get('v'+p.id)?.job===id&&(p.kind==='payment'||p.kind==='purchase'&&p.payment==='cash')).reduce((a,p)=>a+p.amount,0)]]}/>
  <Action run={()=>{choose(id);setJob(j);}}>Edit order</Action></details>;
 })}
 </article>
 <article><h3>Allocate posted transactions</h3>
 <p>Use the usual ledger, purchases and expense forms first. Assign each invoice or receipt once. Split expenses by entering only the Supply share. Record mixed orders on separate invoices. You can correct the team attribution here without changing the original recorder. This changes reporting only.</p>
 <div className="biz-fields"><Field label="Search reference or name" value={query} set={search}/><Select label="Business" value={kind} options={options(['All','Oil','Supply'])} set={filter}/></div>
 {list.slice(0,limit).map(x=>{
  const a=tags.get(x.key);
  return <details key={x.key+'-'+JSON.stringify(a)}><summary>{x.date} · {x.caption} · {rs(x.amount)} · {a?.line||'Oil'} {orders.find(o=>o.id===a?.job)?.j.title}</summary>
  <Allocation record={x} initial={a} jobs={orders.map(o=>[o.id,o.j.title])} save={save}/></details>;
 })}
 {list.length>limit&&<Action run={()=>more(limit+25)}>Show more ({list.length-limit})</Action>}
 </article></>;
}
type AllocationPlan=Extract<Plan,{type:'allocation'}>;
function Allocation({record:x,initial,jobs,save}:{record:{key:string;amount:number;wholesale:boolean};initial?:AllocationPlan;jobs:PickList;save:Editor['save']}){
 const [line,set]=useState(initial?.job||initial?.line||'Oil'),[share,split]=useState(initial?.share??x.amount),[whole,toggle]=useState(initial?.wholesale??x.wholesale);
 const [actor,setActor]=useState(initial?.actor||'');
 const bill=x.key.startsWith('x')&&line!=='Oil';
 return <><Select label="Business / order" options={[...options(['Oil','Supply']),...jobs]} value={line} set={set}/>
 {bill&&<Amount label="Supply share (Rs)" value={share} set={split}/>}
 {x.key.startsWith('e')&&<Select label="Team report · seller or collector" options={[[ '', 'Default attribution'],...options(['Imran','Hassan','Tajammul'])]} value={actor} set={setActor}/>}
 {x.key.startsWith('e')&&<label className="biz-tick"><input type="checkbox" checked={whole} onChange={e=>toggle(e.target.checked)}/>Wholesale · exclude from regular demand</label>}
 {bill&&!(share>0&&share<=x.amount)?<p role="alert">Check the Supply share.</p>:<Action run={()=>save('op-allocation-'+x.key,{type:'allocation',line:line==='Oil'?'Oil':'Supply',job:line.startsWith('op-order-')?line:'',wholesale:whole,actor,...(bill?{share}:{})})}>Save allocation</Action>}</>;
}
export function Management({d,view,division,update}:{d:Source;view:string;division:string;update:(p:Saved[])=>void}){
 const {profile}=useAccount(),[message,notify]=useState(''),[error,warn]=useState(''),lock=useRef(false);
 async function save(id:string,plan:Plan){
  if(lock.current)return false;
  lock.current=true;warn('');notify('Saving…');
  try{
   const version=d.plans.find(x=>x.id===id)?.version||0;
   await savePlan(profile.uid,id,plan,version);
   update([...d.plans.filter(x=>x.id!==id),{id,plan,version:version+1}]);
   notify('Saved to analytics.');return true;
  }catch(e){warn((e as Error).message);notify('');return false;}
  finally{lock.current=false;}
 }
 d=activeSource(d);
 const props={d,save,admin:profile.role==='admin'};
 return <>{view==='Supply'?<Supply {...props}/>:view==='Targets'?<Targets {...props}/>:view==='Cash'?<Cash {...props}/>:<Portfolio d={d} view={view} division={division}/>}
 {(message||error)&&<p className="biz-msg" role={error?'alert':'status'}>{error||message}</p>}</>;
}
export function CreditImpact({summary,division}:{summary:Summary;division:'Oil'|'Supply'|'Company'}){
 const result=summary[division].result,b=summary.credit;
 if(division==='Supply'||!b||result===null)return null;
 return <article><h3>Incentive forecast</h3>
 <Lines rows={[[ 'Unconfirmed credit on eligible sales',b.conditional],['If open targets qualify',result+b.conditional]]}/>
 <p>Confirmed incentives are included in net profit on their recognition dates. Projections exclude previous claims.</p></article>;
}
