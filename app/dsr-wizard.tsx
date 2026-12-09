'use client';
import {lockBodyScroll} from '@/lib/body-scroll-lock';
import {useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {ArrowLeft,ArrowRight,Check,Plus,Trash2,X} from 'lucide-react';
import {money,today} from '@/lib/ledger';
import {dsrTotals,makeDSR,makeRow,optionalAmount,type DSRDraft,type DSRRowInput} from '@/lib/dsr';
import {useAppNavigation} from './app-navigation';

type Props={draft:DSRDraft;row:DSRRowInput;rowIndex:number|null;busy:boolean;error:string;storageStatus:string;onError:(message:string)=>void;onChange:<K extends keyof DSRDraft>(key:K,value:DSRDraft[K])=>void;onRowChange:(row:DSRRowInput)=>void;onOpenRow:(index:number|null)=>void;onSaveRow:(another:boolean)=>void;onSubmit:()=>void};
const reportTitles=['Report date','Salesman name','Route name','Retailers','Expenses paid from cash','Expense details','Physical cash handed over','Review report'];
const rowFields=[['name','Retailer name'],['goods','Goods delivered (optional)'],['bill','Bill amount (Rs)'],['cash','Physical cash received (Rs)'],['online','Online received (Rs)'],['balance','Remaining balance (optional) (Rs)'],['note','Note / invoice number (optional)']] as const;

export default function DSRWizard(p:Props){
 const {screen,navigate,back,dismiss}=useAppNavigation();
 const rowOpen=screen.dsrRowOpen,step=Math.min(7,Math.max(0,screen.dsrStep??0)),rowStep=Math.min(6,Math.max(0,screen.dsrRowStep??0));
 const body=useRef<HTMLDivElement>(null),dialog=useRef<HTMLDivElement>(null);
 const [viewport,setViewport]=useState<{top:number;left:number;width:number;height:number}|null>(null);
 useLayoutEffect(()=>{
  const viewport=window.visualViewport;
  const update=()=>setViewport({top:viewport?.offsetTop??0,left:viewport?.offsetLeft??0,width:viewport?.width??window.innerWidth,height:viewport?.height??window.innerHeight});
  update();viewport?.addEventListener('resize',update);viewport?.addEventListener('scroll',update);window.addEventListener('resize',update);
  const unlockScroll=lockBodyScroll();document.body.classList.add('dsr-wizard-open');
  return()=>{viewport?.removeEventListener('resize',update);viewport?.removeEventListener('scroll',update);window.removeEventListener('resize',update);unlockScroll();document.body.classList.remove('dsr-wizard-open');};
 },[]);
 useLayoutEffect(()=>{
  body.current?.scrollTo(0,0);
  const input=body.current?.querySelector<HTMLInputElement|HTMLTextAreaElement>('input:not([type=date]),textarea');
  if(input)input.focus({preventScroll:true});else if(document.activeElement instanceof HTMLElement)document.activeElement.blur();
 },[step,rowOpen,rowStep]);
 useEffect(()=>{p.onError('');},[step,rowOpen,rowStep,p.onError]);
 useEffect(()=>{const onKey=(event:KeyboardEvent)=>{
  if(event.key==='Escape'){event.preventDefault();back();}
  if(event.key!=='Tab')return;
  const controls=dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),textarea:not(:disabled)');if(!controls?.length)return;
  const first=controls[0],last=controls[controls.length-1];
  if(event.shiftKey&&(document.activeElement===first||!dialog.current?.contains(document.activeElement))){event.preventDefault();last.focus();}
  else if(!event.shiftKey&&(document.activeElement===last||!dialog.current?.contains(document.activeElement))){event.preventDefault();first.focus();}
 };document.addEventListener('keydown',onKey);return()=>document.removeEventListener('keydown',onKey);},[back]);
 function advance(){
  if(p.busy)return;
  try{
   if(rowOpen){
    const [key]=rowFields[rowStep];
    if(key==='name'&&!p.row.name.trim())throw Error('Enter the retailer name.');
    if(['bill','cash','online','balance'].includes(key))optionalAmount(p.row[key]);
    if(rowStep===6){makeRow(p.row);p.onSaveRow(false);}else navigate({dsrRowStep:rowStep+1},true);
   }else{
    if(step===0&&(!/^\d{4}-\d{2}-\d{2}$/.test(p.draft.date)||!Number.isFinite(Date.parse(p.draft.date+'T00:00:00Z'))||new Date(p.draft.date+'T00:00:00Z').toISOString().slice(0,10)!==p.draft.date||p.draft.date>today()))throw Error('Choose a valid date no later than today.');
    if(step===1&&!p.draft.salesman.trim())throw Error('Enter the salesman name.');
    if(step===2&&!p.draft.route.trim())throw Error('Enter the route name.');
    if(step===3&&!p.draft.rows.length)throw Error('Add at least one retailer.');
    if(step===4)optionalAmount(p.draft.expenses);
    if(step===5&&optionalAmount(p.draft.expenses)&&!p.draft.expenseNote.trim())throw Error('Describe the expenses.');
    if(step===6)makeDSR(p.draft);
    if(step===7)p.onSubmit();else navigate({dsrStep:step+1},true);
   }
  }catch(error){p.onError(error instanceof Error?error.message:'Check the entered amount.');}
 }
 const stage=rowOpen?'Retailer details':step<3?'Report details':step===3?'Retailer visits':step<7?'Cash summary':'Review';
 const title=rowOpen?rowFields[rowStep][1]:reportTitles[step];
 const current=rowOpen?rowStep:step,total=rowOpen?7:8;
 function field(label:string,control:ReactNode,hint?:string){return <div className="dsr-field-stage"><label htmlFor="dsr-field" className="dsr-question">{label}</label>{control}{hint&&<p className="dsr-field-hint" id="dsr-field-hint">{hint}</p>}</div>;}
 let content:ReactNode;
 if(rowOpen){
  const [key,label]=rowFields[rowStep];
  const numeric=['bill','cash','online','balance'].includes(key);
  content=field(label,key==='goods'?<textarea id="dsr-field" dir="auto" rows={3} maxLength={1000} value={p.row.goods} placeholder="e.g. 12 bottles oil, 2 cartons" onChange={e=>p.onRowChange({...p.row,goods:e.target.value})}/>:<input id="dsr-field" dir={numeric?'ltr':'auto'} inputMode={numeric?'decimal':'text'} enterKeyHint={rowStep===6?'done':'next'} value={p.row[key]} maxLength={numeric?14:key==='name'?200:1000} placeholder={numeric?(key==='balance'?'Leave blank if unknown':'0'):key==='name'?'Type the shop / retailer name':'Optional'} onChange={e=>p.onRowChange({...p.row,[key]:e.target.value})}/>,key==='online'?'Received in the company account.':undefined);
 }else switch(step){
  case 0:content=field(title,<input id="dsr-field" type="date" max={today()} value={p.draft.date} onChange={e=>p.onChange('date',e.target.value)}/>);break;
  case 1:content=field(title,<input id="dsr-field" autoComplete="name" enterKeyHint="next" maxLength={200} value={p.draft.salesman} placeholder="Your name" onChange={e=>p.onChange('salesman',e.target.value)}/>);break;
  case 2:content=field(title,<input id="dsr-field" dir="auto" enterKeyHint="next" maxLength={200} value={p.draft.route} placeholder="e.g. G-10 / G-11" onChange={e=>p.onChange('route',e.target.value)}/>);break;
  case 3:content=<><div className="dsr-wizard-list-heading"><h2>Retailers <small>{p.draft.rows.length}</small></h2><button type="button" className="secondary small" disabled={p.draft.rows.length>=50} onClick={()=>p.onOpenRow(null)}><Plus size={17}/> Add retailer</button></div>{!p.draft.rows.length&&<p className="quiet">No retailers added.</p>}{p.draft.rows.map((r,i)=><article className="dsr-wizard-retailer" key={i}><div><strong dir="auto">{i+1}. {r.name}</strong><span>Bill Rs {r.bill||0} · Cash Rs {r.cash||0} · Online Rs {r.online||0}</span></div><button type="button" className="text-button" onClick={()=>p.onOpenRow(i)}>Edit</button><button type="button" className="icon-button" aria-label={`Remove ${r.name}`} onClick={()=>p.onChange('rows',p.draft.rows.filter((_,n)=>n!==i))}><Trash2 size={16}/></button></article>)}</>;break;
  case 4:content=field(`${title} (Rs)`,<input id="dsr-field" inputMode="decimal" enterKeyHint="next" value={p.draft.expenses} placeholder="0" onChange={e=>p.onChange('expenses',e.target.value)}/>, 'Expenses paid from physical cash, such as lunch or fuel.');break;
  case 5:content=field(title,<textarea id="dsr-field" rows={3} dir="auto" maxLength={2000} value={p.draft.expenseNote} placeholder="e.g. Lunch 400, fuel 600" onChange={e=>p.onChange('expenseNote',e.target.value)}/>, 'Leave blank if there were no expenses.');break;
  case 6:content=field(`${title} (Rs)`,<input id="dsr-field" inputMode="decimal" enterKeyHint="next" value={p.draft.handedOver} placeholder="0" onChange={e=>p.onChange('handedOver',e.target.value)}/>, 'The physical cash given to the company at day end.');break;
  default:{let checked;try{checked=makeDSR(p.draft);}catch{}content=<><h2>Review report</h2><p className="dsr-review-meta" dir="auto">{p.draft.date} · {p.draft.salesman} · {p.draft.route}</p>{checked&&<DSRTotals rows={checked.rows} expenses={checked.expenses} handedOver={checked.handedOver}/>}<h3>{p.draft.rows.length} retailers</h3>{p.draft.rows.map((r,i)=><article key={i} className="dsr-review-row"><strong dir="auto">{r.name}</strong>{r.goods&&<p dir="auto">{r.goods}</p>}<p>Bill Rs {r.bill||0} · Cash Rs {r.cash||0} · Online Rs {r.online||0}</p><p>Remaining balance: {r.balance?`Rs ${r.balance}`:'Not provided'}</p>{r.note&&<p dir="auto">{r.note}</p>}</article>)}<p className="dsr-field-hint" dir="auto">Expenses: {p.draft.expenseNote||'None'}</p><p className="dsr-field-hint">Report only; retailer ledgers are unchanged.</p></>;}
 }
 return <div className={`dsr-wizard-viewport${viewport&&viewport.height<500?' dsr-compact':''}`} style={viewport?{top:viewport.top,left:viewport.left,width:viewport.width,height:viewport.height}:undefined}><div className="dsr-wizard" role="dialog" aria-modal="true" aria-label={rowOpen?'DSR retailer entry':'Daily sales report entry'} ref={dialog}><form onSubmit={e=>{e.preventDefault();advance();}}><header className="dsr-wizard-header"><div className="dsr-wizard-topline"><button type="button" className="icon-button" aria-label="Previous step" onClick={back} disabled={p.busy}><ArrowLeft size={22}/></button><div><strong>{rowOpen?(p.rowIndex===null?`Retailer ${p.draft.rows.length+1}`:`Edit retailer ${p.rowIndex+1}`):'Daily sales report'}</strong><span>{stage} · {current+1} of {total}</span></div><button type="button" className="icon-button" aria-label={rowOpen?'Close retailer entry':'Save and close report'} onClick={dismiss} disabled={p.busy}><X size={21}/></button></div><div className="dsr-step-progress" role="progressbar" aria-label="Form progress" aria-valuenow={current+1} aria-valuemin={1} aria-valuemax={total}><span style={{width:`${(current+1)/total*100}%`}}/></div></header><div className="dsr-wizard-body" ref={body}><fieldset disabled={p.busy}>{p.error&&<div role="alert" className="alert">{p.error}</div>}{content}</fieldset></div><footer className="dsr-wizard-footer">{rowOpen&&rowStep===6&&<button type="button" className="secondary full" disabled={p.busy} onClick={()=>p.onSaveRow(true)}><Plus size={17}/> Save & add another</button>}<button type="submit" className="primary full dsr-next" disabled={p.busy}>{p.busy?'Submitting · syncing…':rowOpen&&rowStep===6?<><Check size={19}/> Save retailer</>:!rowOpen&&step===7?<><Check size={19}/> Submit daily sales report</>:<>Next <ArrowRight size={20}/></>}</button><p role="status">{p.storageStatus}</p></footer></form></div></div>;
}

export function DSRTotals({rows,expenses,handedOver,deposited}:{rows:Parameters<typeof dsrTotals>[0]['rows'];expenses:number;handedOver:number;deposited?:number}){
 const t=dsrTotals({rows,expenses,handedOver,deposited});
 const values:[string,number][]=[['Total bills',t.sales],['Physical cash received',t.cash],['Online received',t.online],['Total received',t.received],['Expenses',expenses],...(deposited?[['Previously recorded cash transfer',deposited] as [string,number]]:[]),['Physical cash handed over',handedOver],['Cash still with salesman',t.held]];
 return <dl className="dsr-totals">{values.map(([name,value])=><div key={name}><dt>{name}</dt><dd>Rs {money(value)}</dd></div>)}</dl>;
}
