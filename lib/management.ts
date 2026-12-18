import {SUPPLY_EXPENSE_CATEGORY} from './expenses';
import {pnlStart,quarterSchedule} from './pnl';
import {z} from 'zod';
import {businessReport,type ReportInput,type Spend,type Purchase} from './business-report';
import {addDays,creditLedger,ledger,daysBetween,type Entry,type Retailer} from './ledger';
import {canonicalRetailerId} from './retailer-merge';
import type {InventoryProduct} from './inventory';
import {productBook} from './trade-stock';
function stockValue(p:InventoryProduct){try{return productBook(p).totalCostPaisa;}catch{return null;}}
import {itemSalesSummary} from './dsr-item-sales';

const key=z.string().trim().min(1).max(220),amount=z.number().int().min(0).max(1e12),date=z.iso.date();
const rate=z.object({product:key,from:date,to:date,price:amount});
export const terms=z.object({
 title:key,vendor:key,from:date,to:date,target:amount,extra:amount.nullable(),carry:amount,carryCredit:amount,
 basis:z.enum(['Purchases','Sales']),rates:z.array(rate),exclude:z.array(key),bonusOnlyRated:z.boolean(),
 pnlTiming:z.enum(['end','monthly']).optional(),confirmed:amount.nullable(),used:amount,reference:z.string().max(600)
}).superRefine((s,ctx)=>{
 const bad=(message:string)=>ctx.addIssue({code:'custom',message});
 if(s.from>s.to||!s.target)bad('Enter a positive target and valid quarter dates.');
 if(s.pnlTiming==='monthly'){
  try{quarterSchedule({...s,confirmed:3});}catch{bad('Monthly recognition requires three calendar months.');}
 }
 if(s.used>(s.confirmed??0))bad('Redemption exceeds confirmed credit.');
 s.rates.forEach((r,i)=>{
  if(r.from<s.from||r.to>s.to||r.from>r.to)bad('Keep each rate window within the quarter.');
  if(s.rates.slice(0,i).some(p=>p.product===r.product&&p.from<=r.to&&p.to>=r.from))bad('Rate windows for a product cannot overlap.');
 });
});
export const plans=z.discriminatedUnion('type',[
 z.object({type:z.literal('scheme'),terms}),
 z.object({type:z.literal('claim'),vendor:key,title:key,due:amount,issued:amount,used:amount}).refine(c=>c.used<=c.issued&&c.issued<=c.due,'Check issued and redeemed credit.'),
 z.object({type:z.literal('writeoff'),retailer:key,date,amount:z.number().int().nonnegative()}),
 z.object({type:z.literal('party'),line:z.enum(['Oil','Supply','Both'])}),
 z.object({type:z.literal('allocation'),line:z.enum(['Oil','Supply']),job:z.string().max(120),share:amount.optional(),wholesale:z.boolean().optional(),actor:z.string().max(100).optional()}),
 z.object({type:z.literal('order'),title:key,customer:key,vendor:key,date}),
 z.object({type:z.literal('flow'),title:key,date,amount,direction:z.enum(['In','Out']),certain:z.boolean(),closed:z.boolean()})
]);
export type Plan=z.infer<typeof plans>;
export type Scheme=z.infer<typeof terms>;
export type Saved={id:string;version:number;plan:Plan};
export type Source=Omit<ReportInput,'expenses'|'purchases'>&{
 expenses:(Spend&{id:string;date:string;description:string;categoryId?:string})[];
 purchases:(Purchase&{pnl?:boolean;id:string;date:string;amount:number;number:string;payment:string;advanceAppliedPaisa?:number})[];
 stock:InventoryProduct[];directory:Map<string,Retailer>;vendors:{id:string;name:string;balancePaisa:number}[];
 cash:number;bank:{name:string;maturityDate:string;outstandingPaisa:number}[];
 history:Entry[];plans:Saved[];from:string;to:string;now:string;
};
export function checkPlan(id:string,body:unknown){
 const p=plans.parse(body);
 if(!id.startsWith((p.type==='scheme'||p.type==='claim'?'admin-':'op-')+p.type+'-'))throw Error('Invalid analytics record type.');
 return p;
}
export function allocations(saved:Saved[]){
 return new Map(saved.flatMap(({id,plan:p})=>p.type==='allocation'?[[id.slice('op-allocation-'.length),p] as const]:[]));
}
export type BusinessTag=Extract<Plan,{type:'party'}>['line'];
type Allocations=ReturnType<typeof allocations>;
type PartyTags=Map<string,BusinessTag>;
export function partyTags(plans:Saved[]):PartyTags{
 return new Map(plans.flatMap(({id,plan})=>plan.type==='party'?[[id.slice('op-party-'.length),plan.line] as const]:[]));
}
export function saleBusiness(entry:Entry,tags:Allocations,parties:PartyTags){
 const original=entry.returnInfo?.sourceSaleId;
 return tags.get('e'+entry.id)?.line??(original?tags.get('e'+original)?.line:undefined)??(parties.get('c'+entry.retailerId)==='Supply'?'Supply':'Oil');
}
function purchaseBusiness(p:Source['purchases'][number],tags:Allocations,parties:PartyTags){
 return tags.get('v'+p.id)?.line??(parties.get('v'+p.vendorId)==='Supply'?'Supply':'Oil');
}
export function activeSource(d:Source):Source{
 const active=(e:Entry)=>!d.directory.get(canonicalRetailerId(e.retailerId,d.directory))?.deletedAt;
 return {...d,entries:d.entries.filter(active),history:d.history.filter(active)};
}
export function divide(d:Source,scope:string){
 d=activeSource(d);
 const tags=allocations(d.plans),parties=partyTags(d.plans);
 function include(key:string,line:string){
  return scope==='Company'||(scope==='Oil'||scope==='Supply'?line===scope:tags.get(key)?.job===scope);
 }
 const entries=d.entries.filter(e=>include('e'+e.id,saleBusiness(e,tags,parties)));
 const purchases=d.purchases.filter(p=>p.date>=d.from&&p.date<=d.to&&include('v'+p.id,purchaseBusiness(p,tags,parties)));
 const expenses=d.expenses.flatMap(x=>{
  const tag=tags.get('x'+x.id),supply=x.categoryId===SUPPLY_EXPENSE_CATEGORY.id?x.amount:tag?.line==='Supply'?Math.min(x.amount,tag.share??x.amount):0;
  const amount=scope==='Company'?x.amount:scope==='Oil'?x.amount-supply:scope==='Supply'||tag?.job===scope?supply:0;
  return amount?[{...x,amount}]:[];
 });
 const attribution=new Map<string,string>();
 for(const e of entries){
  const id=e.returnInfo?.sourceSaleId;
  const actor=tags.get('e'+e.id)?.actor||(id?tags.get('e'+id)?.actor:'');
  if(actor)attribution.set(e.id,actor);
 }
 const vendorEffect=purchases.reduce((sum,p)=>p.kind==='adjustment'&&p.pnl===true&&p.date>=pnlStart?sum-p.amount:sum,0);
 let writeOff=0,incentives=0;
 if(scope==='Oil'||scope==='Company')for(const {plan} of d.plans){
  if(plan.type==='writeoff'&&plan.date>=d.from&&plan.date<=d.to&&d.directory.get(plan.retailer)?.deletedAt)writeOff+=plan.amount;
  if(plan.type==='scheme')for(const item of quarterSchedule(plan.terms)){
   if(item.date>=d.from&&item.date<=d.to)incentives+=item.amount;
  }
 }
 const input={...d,entries,purchases,expenses,attribution,vendorEffect,writeOff,incentives};
 return {input,report:businessReport(input)};
}
export function incentive(d:Source,s:Scheme){
 d=activeSource(d);
 const rows=new Map<string,{ml:number;credit:number}>(),tags=allocations(d.plans),parties=partyTags(d.plans);
 let volume=s.carry,weighted=0,bonusVolume=s.bonusOnlyRated?0:s.carry,missing=0;
 function add(id:string,day:string,pieces:number,size?:number|null){
  const p=d.catalog.get(id);
  if(!p){missing++;return;}
  if(p.brandId!=='zic'||s.exclude.includes(id))return;
  const ml=(size??p.volumeMl??0)*pieces;
  if(!ml){missing++;return;}
  const r=s.rates.find(x=>x.product===id&&day>=x.from&&day<=x.to);
  const row=rows.get(id)??{ml:0,credit:0};
  row.ml+=ml;row.credit+=ml*(r?.price??0);rows.set(id,row);
  volume+=ml;weighted+=ml*(r?.price??0);
  if(r||!s.bonusOnlyRated)bonusVolume+=ml;
 }
 if(s.basis==='Purchases'){
  for(const p of d.purchases)if(p.kind==='purchase'&&p.vendorId===s.vendor&&p.date>=s.from&&p.date<=s.to&&purchaseBusiness(p,tags,parties)!=='Supply'){
   if(!p.items?.length)missing++;
   for(const l of p.items||[])add(l.productId,p.date,l.quantityPieces,l.volumeMl);
  }
 }else{
  for(const e of d.history){
   if(e.status!=='approved'||e.date<s.from||e.date>s.to||saleBusiness(e,tags,parties)==='Supply')continue;
   if(e.type==='sale'||e.type==='cash-sale'){
    if(!e.items?.length)missing++;
    for(const l of e.items||[])add(l.productId,e.date,l.quantityPieces,l.volumeMl);
   }
   if(e.type==='sale-return'&&e.returnInfo)add(e.returnInfo.productId,e.date,-e.returnInfo.quantityPieces,e.returnInfo.newProduct?.volumeMl);
  }
 }
 const base=s.carryCredit+Math.round(weighted/1000),scenario=(price:number)=>Math.max(0,base+Math.round(bonusVolume*price/1000));
 return {volume,base,scenario,rows,missing,gap:Math.max(s.target-volume,0),days:Math.max(0,1+daysBetween(d.now<s.from?s.from:d.now,s.to))};
}
export function insights(d:Source){
 d=activeSource(d);
 const tags=allocations(d.plans),people=new Map<string,{sales:number;cost:number;missing:boolean;recovery:number}>(),last=new Map<string,string>();
 const records=new Map<string,Entry[]>(),ordinary=new Map<string,number>();
 const root=(id:string)=>canonicalRetailerId(id,d.directory);
 for(const e of d.history){
  // Aging uses the same complete history as the ledger. Older confirmed
  // entries have no status; creditLedger excludes pending and cancelled rows.
  const id=root(e.retailerId),list=records.get(id)||[];list.push(e);records.set(id,list);
  if(e.status!=='approved')continue;
  if(e.type==='sale'||e.type==='cash-sale')for(const l of e.items||[])if(e.date>(last.get(l.productId)||''))last.set(l.productId,e.date);
 }
 for(const e of d.entries){
  if(e.status!=='approved'||!['sale','cash-sale','sale-return','recovery'].includes(e.type))continue;
  const id=root(e.retailerId),a=people.get(id)||{sales:0,cost:0,missing:false,recovery:0};
  people.set(id,a);
  if(e.type==='recovery'){a.recovery+=e.amount;continue;}
  const refund=e.type==='sale-return',c=d.costs.get(e.id),v=refund?c?.cogsReversalPaisa:c?.costPaisa;
  a.sales+=refund?-e.amount:e.amount;
  if(!c||c.entryId!==e.id||v===undefined||!Number.isSafeInteger(v)||v<0||(refund?c?.revenueReversalPaisa:c?.revenuePaisa)!==e.amount)a.missing=true;
  else a.cost+=refund?-v:v;
  if(!(tags.get('e'+e.id)?.wholesale??d.customers.has(e.retailerId))&&!refund)
   for(const l of e.items||[])ordinary.set(l.productId,(ordinary.get(l.productId)||0)+l.quantityPieces);
 }
 const customers=[...d.directory.values()].filter(r=>!r.mergedInto&&!r.deletedAt).map(r=>{
  const a=people.get(r.id),b=creditLedger(r,records.get(r.id)||[],d.now,d.directory);
  const pendingDelta=ledger(r,records.get(r.id)||[],d.now,d.directory).balance-b.balance;
  return {name:r.name,id:r.id,pendingDelta,balance:b.balance,overdue:b.overdue,sales:a?.sales??0,recovery:a?.recovery??0,profit:a?.missing?null:(a?.sales??0)-(a?.cost??0)};
 });
 const days=1+daysBetween(d.from,d.to);
 const approved=d.entries.filter(e=>e.status==='approved'&&!e.itemsInvalid);
 const items=itemSalesSummary(approved).items;
 const expensesByItem=new Map<string,number>(),missing=new Set<string>();
 for(const e of approved){
  const c=d.costs.get(e.id);
  if(e.type==='sale-return'&&e.returnInfo){
   const id=e.returnInfo.productId;
   if(!c||c.entryId!==e.id||c.revenueReversalPaisa!==e.amount||c.cogsReversalPaisa===undefined||!Number.isSafeInteger(c.cogsReversalPaisa)||c.cogsReversalPaisa<0)missing.add(id);
   else expensesByItem.set(id,(expensesByItem.get(id)||0)-c.cogsReversalPaisa);
  }else if(e.type==='sale'||e.type==='cash-sale'){
   if(!c?.allocations?.length||c.entryId!==e.id||c.revenuePaisa!==e.amount||c.allocations.some(a=>!Number.isSafeInteger(a.costPaisa)||a.costPaisa<0)||c.allocations.reduce((a,x)=>a+x.costPaisa,0)!==c.costPaisa){
    for(const l of e.items||[])missing.add(l.productId);
   }else for(const l of c.allocations)expensesByItem.set(l.productId,(expensesByItem.get(l.productId)||0)+l.costPaisa);
  }
 }
 const stock=d.stock.map(p=>{
  const sold=ordinary.get(p.id)||0,i=items.find(x=>x.productId===p.id);
  return {id:p.id,name:p.name,brand:p.brandId,gross:missing.has(p.id)?null:(i?.netSalesPaisa||0)-(expensesByItem.get(p.id)||0),value:stockValue(p),pieces:p.quantityPieces,last:last.get(p.id),sold,net:(i?.soldPieces||0)-(i?.returnedPieces||0),cover:sold?p.quantityPieces*days/sold:null};
 });
 return {customers,stock};
}
export function capital(d:Source,customers:ReturnType<typeof insights>['customers'],inventory:number){
 const receivable=customers.reduce((a,x)=>a+Math.max(0,x.balance),0),advances=customers.reduce((a,x)=>a+Math.max(0,-x.balance),0);
 const payable=d.vendors.reduce((a,v)=>a+Math.max(0,v.balancePaisa),0),prepaid=d.vendors.reduce((a,v)=>a+Math.max(0,-v.balancePaisa),0);
 const flows=d.plans.flatMap(({plan:p})=>p.type==='flow'&&!p.closed?[p]:[]);
 const forecast=[7,15,30,60].map(days=>{
  const end=addDays(d.now,days);
  const bank=d.bank.reduce((v,b)=>v+(b.maturityDate&&b.maturityDate<=end?b.outstandingPaisa:0),0);
  let incoming=0,outgoing=bank,likely=0;
  for(const f of flows)if(f.date<=end){
   if(f.direction==='Out')outgoing+=f.amount;
   else if(f.certain)incoming+=f.amount;
   else likely+=f.amount;
  }
  return {days,incoming,outgoing,likely,closing:d.cash+incoming-outgoing};
 });
 return {receivable,advances,payable,prepaid,working:d.cash+inventory+receivable+prepaid-payable-advances,forecast};
}

// Only sold pieces from qualifying lots are eligible for the P&L projection.
// Keep supplier confirmations separate when the amount does not reconcile.
export function profitBridge(d:Source){
 d=activeSource(d);
 const tags=allocations(d.plans),parties=partyTags(d.plans),orders=new Map(d.purchases.filter(p=>p.kind==='purchase'&&purchaseBusiness(p,tags,parties)!=='Supply').map(p=>[p.id,p]));
 let conditional=0,confirmed=0,unmatched=0;
 for(const {plan} of d.plans){
  if(plan.type!=='scheme')continue;
  const s=plan.terms,progress=incentive(d,s);
  let weighted=0;
  function add(id:string,date:string,ml:number){
   if(s.exclude.includes(id)||d.catalog.get(id)?.brandId!=='zic'||date<s.from||date>s.to)return;
   const rate=s.rates.find(x=>x.product===id&&x.from<=date&&x.to>=date);
   weighted+=ml*((rate?.price??0)+(!s.bonusOnlyRated||rate?s.extra??0:0));
  }
  for(const e of d.entries){
   if(e.status!=='approved'||saleBusiness(e,tags,parties)==='Supply')continue;
   const refund=e.type==='sale-return';
   if(!refund&&e.type!=='sale'&&e.type!=='cash-sale')continue;
   if(s.basis==='Sales'){
    if(refund&&e.returnInfo){
     const t=e.returnInfo;
     add(t.productId,e.date,-t.quantityPieces*(t.newProduct?.volumeMl??d.catalog.get(t.productId)?.volumeMl??0));
    }else for(const l of e.items||[])add(l.productId,e.date,l.quantityPieces*(l.volumeMl??d.catalog.get(l.productId)?.volumeMl??0));
   }else{
    for(const a of d.costs.get(e.id)?.allocations||[]){
     const p=orders.get(a.id);
     if(!p||p.vendorId!==s.vendor)continue;
     const l=p.items?.find(l=>l.productId===a.productId);
     if(l)add(a.productId,p.date,(refund?-1:1)*a.pieces*(l.volumeMl??d.catalog.get(a.productId)?.volumeMl??0));
    }
   }
  }
  const benefit=Math.round(weighted/1000);
  if(s.confirmed===null)conditional+=benefit;
  else if(!progress.missing&&progress.gap===0&&progress.scenario(s.extra??0)===s.confirmed)confirmed+=benefit;
  else if(benefit)unmatched++;
 }
 return {conditional,confirmed,unmatched};
}

// Split the same Oil population used by the consolidated P&L. Shared costs stay there.
export function oilChannels(d:Source){
 const {input,report}=divide(d,'Oil'),tags=allocations(d.plans);
 const groups:{Distribution:Entry[];Wholesale:Entry[]}={Distribution:[],Wholesale:[]};
 for(const e of input.entries){
  const original=e.returnInfo?.sourceSaleId;
  const wholesale=tags.get('e'+e.id)?.wholesale
   ??(original?tags.get('e'+original)?.wholesale:undefined)
   ??d.customers.has(e.retailerId);
  groups[wholesale?'Wholesale':'Distribution'].push(e);
 }
 const channel=(entries:Entry[])=>businessReport({...input,entries,expenses:[],purchases:[],vendorEffect:0,writeOff:0,incentives:0});
 return {Combined:report,Distribution:channel(groups.Distribution),Wholesale:channel(groups.Wholesale)};
}
