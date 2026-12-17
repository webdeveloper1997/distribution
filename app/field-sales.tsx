'use client';
import {useEffect,useRef,useState} from 'react';
import {collection,doc,onSnapshot,runTransaction,serverTimestamp} from '@/lib/firestore';
import {db} from '@/lib/firebase';
import {fieldReports,type Audience,type FieldReport} from '@/lib/field-sales';
import {checkPlan,type Saved} from '@/lib/management';
import type {CatalogRow} from '@/lib/business-report';
import type {Entry,Retailer} from '@/lib/ledger';
import {Bars,Lines,litres,rs} from './report-ui';

// Only mounted by an administrator. Reuse the full synchronized ledger.
export function PublishSales({ready,entries,directory}:{ready:boolean;entries:Entry[];directory:Retailer[]}){
 const [plans,savePlans]=useState<Saved[]>(),[staff,saveStaff]=useState<Map<string,string>>(),[catalog,saveCatalog]=useState<Map<string,CatalogRow>>();
 const [failed,fail]=useState(false),[attempt,retry]=useState(0);
 const published=useRef(new Map<string,string>());
 useEffect(()=>{
  if(failed)return;
  const stop=['analyticsPlans','staffDirectory','inventoryViews'].map(name=>onSnapshot(collection(db,name),{includeMetadataChanges:true},snap=>{
   if(snap.metadata.fromCache||snap.metadata.hasPendingWrites)return;
   try{
    if(name==='analyticsPlans')savePlans(snap.docs.map(d=>({id:d.id,version:d.data().version,plan:checkPlan(d.id,JSON.parse(d.data().body))})));
    if(name==='staffDirectory')saveStaff(new Map(snap.docs.map(d=>[d.id,d.data().name])));
    if(name==='inventoryViews')saveCatalog(new Map(snap.docs.map(d=>[d.id,d.data() as CatalogRow])));
   }catch{fail(true);}
  },()=>fail(true)));
  return ()=>stop.forEach(fn=>fn());
 },[attempt,failed]);
 useEffect(()=>{
  if(!ready||!plans||!staff||!catalog||failed)return;
  let active=true;
  const timer=setTimeout(async()=>{
   try{
    const reports=fieldReports(entries,new Map(directory.map(p=>[p.id,p])),plans,catalog,staff);
    for(const [id,report] of reports){
     if(!active)return;
     const body=JSON.stringify(report);
     if(published.current.get(id)===body)continue;
     await runTransaction(db,async tx=>{
      const ref=doc(db,'fieldSales',id),snapshot=await tx.get(ref);
      if(active&&snapshot.data()?.body!==body)tx.set(ref,{body,at:serverTimestamp()});
     });
     if(active)published.current.set(id,body);
    }
   }catch{if(active)fail(true);}
  },1200);
  return ()=>{active=false;clearTimeout(timer);};
 },[entries,directory,ready,plans,catalog,staff,failed]);
 return failed?<button className="alert" onClick={()=>{savePlans(undefined);saveStaff(undefined);saveCatalog(undefined);fail(false);retry(n=>n+1);}}>Staff sales summary unavailable · Retry</button>:null;
}

export function FieldSales({audience,month}:{audience:Audience;month:string}){
 const [channel,select]=useState<keyof FieldReport>('Combined');
 const [data,set]=useState<FieldReport>(),[message,show]=useState('Checking approved sales…'),[stamp,time]=useState('');
 const [metric,choose]=useState<'Sales'|'Litres'|'Units'>('Sales');
 useEffect(()=>onSnapshot(doc(db,'fieldSales',audience+'-'+month),{includeMetadataChanges:true},snapshot=>{
  try{
   const saved=snapshot.data();
   if(!saved){set(undefined);show(snapshot.metadata.fromCache?'Connecting…':'No published sales for this month.');return;}
   set(JSON.parse(saved.body));
   time((snapshot.metadata.fromCache?'Offline copy · ':'Updated ')+saved.at.toDate().toLocaleString('en-PK',{timeZone:'Asia/Karachi',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}));
  }catch{set(undefined);show('Summary unavailable. Reopen Analytics to retry.');}
 },()=>{set(undefined);show('Could not load sales. Reconnect and reopen Analytics.');}),[month,audience]);
 if(!data)return <p role="status">{message}</p>;
 const g=data[channel],t=g.total,oil=audience==='oil';
 const value=(r:typeof t)=>metric==='Sales'?r.sales-r.returns:metric==='Units'?r.pieces:r.ml;
 return <>
 <div className="biz-channels" role="group" aria-label="Sales channel">{(['Combined','Distribution','Wholesale'] as const).map(c=><button key={c} aria-pressed={c===channel} onClick={()=>select(c)}>{c}</button>)}</div>
 <div className="biz-hero"><small>{oil?'Oil':'ZIC'} · {channel} net sales</small><strong>{rs(t.sales-t.returns)}</strong>
 <span>Approved sales after discounts and returns</span><div className="biz-kpis"><span>Net litres<b>{litres(t.ml)}</b></span><span>Invoices<b>{t.invoices}</b></span></div></div>
 <article><h3>Sales breakdown</h3><Lines rows={[[ 'Before discounts',t.sales+t.discount],['Discounts',-t.discount],['Returns',-t.returns],['Net sales',t.sales-t.returns]]}/>
 {oil&&<Lines rows={[[ 'Recoveries',t.receipts]]}/>}<p>{stamp}</p></article>
 {g.missing>0&&<p role="status">Some older entries lack item details. Product and litre totals may be incomplete.</p>}
 <div className="biz-tabs" aria-label="Chart measure" role="group">{(['Sales','Litres','Units'] as const).map(k=><button key={k} aria-pressed={k===metric} onClick={()=>choose(k)}>{k}</button>)}</div>
 {([['By product',g.products],['By salesperson',g.people],['By day',g.days]] as const).map(([title,rows])=><Bars key={title} title={title+' · '+metric} rows={(title==='By day'?rows:[...rows].sort((a,b)=>value(b)-value(a))).map(r=>[r.name,value(r)])} format={metric==='Sales'?rs:metric==='Litres'?litres:n=>n.toLocaleString()}/>)}
 {oil&&<Bars title="Recoveries by staff member" rows={g.people.map(p=>[p.name,p.receipts])}/>}
 </>;
}
