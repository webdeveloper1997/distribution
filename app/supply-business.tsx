'use client';
import {useEffect,useState,type FormEvent} from 'react';
import {Package,Plus} from 'lucide-react';
import {useAccount} from './auth-gate';
import {db} from '@/lib/firebase';
import {readReportRows} from '@/lib/report-session';
import {savePlan} from '@/lib/business-reader';
import {checkPlan,type Plan} from '@/lib/management';
import {today,type Retailer} from '@/lib/ledger';
import './business-analytics.css';

type Order=Extract<Plan,{type:'order'}>;
type OrderRow={id:string;version:number;order:Order};
const blank=():Order=>({type:'order',title:'',customer:'',vendor:'',date:today()});
export default function SupplyBusiness({directory}:{directory:Map<string,Retailer>}){
 const {profile,scope}=useAccount();
 const [orders,setOrders]=useState<OrderRow[]>();
 const [vendors,setVendors]=useState<{id:string;name:string;deleted?:boolean}[]>([]);
 const [editing,setEditing]=useState<OrderRow|null>(null),[form,setForm]=useState<Order|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[retry,setRetry]=useState(0);
 const customers=[...directory.values()].filter(row=>row.accountType==='customer'&&!row.deletedAt&&!row.mergedInto);
 useEffect(()=>{
  let active=true;
  Promise.all([readReportRows(db,'analyticsPlans'),readReportRows(db,'vendors')]).then(([plans,suppliers])=>{
   if(!active)return;
   setOrders(plans.filter(d=>d.id.startsWith('op-order-')).flatMap(d=>{
    const value=d.data(),order=checkPlan(d.id,JSON.parse(value.body));
    return order.type==='order'?[{id:d.id,version:value.version,order}]:[];
   }));
   setVendors(suppliers.map(d=>({id:d.id,name:String(d.data().name),deleted:d.data().deleted})));
  }).catch(e=>{if(active)setError(e.message);});
  return()=>{active=false;};
 },[scope,retry]);
 async function save(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!form||busy)return;
  const order={...form,title:form.title.trim()};
  if(!order.title){setError('Enter an order reference.');return;}
  const id=editing?.id??'op-order-'+crypto.randomUUID(),version=editing?.version??0;
  setBusy(true);setError('');setNotice('');
  try{
   await savePlan(profile.uid,id,order,version);
   setOrders(previous=>[...(previous??[]).filter(row=>row.id!==id),{id,order,version:version+1}]);
   setNotice(editing?'Order updated':'Order created');setForm(null);setEditing(null);
  }catch(e){setError(e instanceof Error?e.message:'Could not save the order.');}
  finally{setBusy(false);}
 }
 return <section className="biz supply-orders" aria-label="Supply Business">
  <header className="supply-orders-heading"><Package size={23} aria-hidden="true"/><h2>Supply Business</h2>
   {orders&&profile.role==='admin'&&!form&&<button className="primary" onClick={()=>{setEditing(null);setForm(blank());}}><Plus size={17}/> New order</button>}
  </header>
  {error&&<p role="alert">{error} {!orders&&<button className="secondary" onClick={()=>{setError('');setRetry(n=>n+1);}}>Retry</button>}</p>}
  {notice&&<p role="status">{notice}</p>}
  {form&&<article><h3>{editing?'Edit supply order':'New supply order'}</h3>
   <form className="supply-order-form" onSubmit={save}>
    <label>Order reference<input required maxLength={120} value={form.title} onChange={e=>setForm({...form,title:e.target.value})}/></label>
    <label>Order date<input required type="date" value={form.date} onChange={e=>setForm({...form,date:e.target.value})}/></label>
    <label>Customer<select aria-label="Customer" required value={form.customer} onChange={e=>setForm({...form,customer:e.target.value})}>
     <option value="">Choose customer</option>{customers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
     {form.customer&&!customers.some(c=>c.id===form.customer)&&<option value={form.customer}>{directory.get(form.customer)?.name||'Previous customer'}</option>}
    </select></label>
    <label>Vendor<select aria-label="Vendor" required value={form.vendor} onChange={e=>setForm({...form,vendor:e.target.value})}>
     <option value="">Choose vendor</option>{vendors.filter(v=>!v.deleted||v.id===form.vendor).map(v=><option key={v.id} value={v.id}>{v.name}</option>)}
     {form.vendor&&!vendors.some(v=>v.id===form.vendor)&&<option value={form.vendor}>Previous vendor</option>}
    </select></label>
    <div className="supply-order-actions"><button type="button" className="secondary" disabled={busy} onClick={()=>setForm(null)}>Cancel</button><button className="primary" disabled={busy}>{busy?'Saving…':'Save order'}</button></div>
   </form>
  </article>}
  {!orders&&!error&&<p role="status">Loading orders…</p>}
  {orders&&!orders.length&&!form&&<article><h3>No supply orders yet</h3><p>Add your customer and vendor, then create your first order.</p></article>}
  {orders?.slice().sort((a,b)=>b.order.date.localeCompare(a.order.date)).map(row=><article className="supply-order-card" key={row.id}>
   <div><small>{row.order.date}</small><h3>{row.order.title}</h3><p>{directory.get(row.order.customer)?.name||'Customer'} · {vendors.find(v=>v.id===row.order.vendor)?.name||'Vendor'}</p></div>
   {profile.role==='admin'&&!form&&<button className="secondary" onClick={()=>{setEditing(row);setForm(row.order);}}>Edit order</button>}
  </article>)}
 </section>;
}
