import type {Entry,Retailer} from './ledger';
import {canonicalRetailerId} from './retailer-merge';
import {allocations,partyTags,saleBusiness,type Saved} from './management';
import {itemSalesSummary} from './dsr-item-sales';
import type {CatalogRow} from './business-report';

export type Audience='oil'|'zic';
export const fieldAudience=(role:string,name:string):Audience|undefined=>role==='zic-salesperson'?'zic':role==='salesman'&&['Tajammul','Test Salesperson'].includes(name)?'oil':undefined;
const metrics=()=>({sales:0,returns:0,ml:0,pieces:0,receipts:0,invoices:0,discount:0});
type Metrics=ReturnType<typeof metrics>;
function group(){
 return {total:metrics(),products:new Map<string,Metrics>(),people:new Map<string,Metrics>(),days:new Map<string,Metrics>(),missing:0};
}
function serialize(g:ReturnType<typeof group>){
 const rows=(m:Map<string,Metrics>)=>[...m].sort(([a],[b])=>a.localeCompare(b)).map(([name,value])=>({name,...value}));
 return {total:g.total,missing:g.missing,products:rows(g.products),people:rows(g.people),days:rows(g.days)};
}
export type FieldReport=Record<'Combined'|'Distribution'|'Wholesale',ReturnType<typeof serialize>>;
function row(m:Map<string,Metrics>,key:string){
 if(!m.has(key))m.set(key,metrics());
 return m.get(key)!;
}
function add(to:Metrics,from:Metrics){
 for(const key of Object.keys(from) as (keyof Metrics)[])to[key]+=from[key];
}
// Explicit projection. No document ids, party names, invoice payloads, balances or costs.
export function fieldReports(entries:Entry[],directory:Map<string,Retailer>,plans:Saved[],catalog:Map<string,CatalogRow>,staff:Map<string,string>){
 const tags=allocations(plans),parties=partyTags(plans),seen=new Set<string>();
 const monthly=new Map<string,Entry[]>();
 for(const e of entries){
  if(seen.has(e.id)||!['sale','cash-sale','sale-return','recovery'].includes(e.type))continue;
  seen.add(e.id);
  const month=e.date.slice(0,7);
  if(!monthly.has(month))monthly.set(month,[]);
  if(e.status!=='approved'||directory.get(canonicalRetailerId(e.retailerId,directory))?.deletedAt)continue;
  monthly.get(month)!.push(e);
 }
 const reports=new Map<string,FieldReport>();
 for(const [month,rows] of monthly){
  const groups=()=>({Combined:group(),Distribution:group(),Wholesale:group()});
  const oil=groups(),zic=groups();
  for(const e of rows){
   const tag=tags.get('e'+e.id),original=e.returnInfo?.sourceSaleId,source=original?tags.get('e'+original):undefined;
   if(saleBusiness(e,tags,parties)==='Supply')continue;
   const customer=directory.get(e.retailerId)?.accountType==='customer';
   const channel=(tag?.wholesale??source?.wholesale??customer)?'Wholesale':'Distribution';
   const recorder=staff.get(e.submittedBy||e.createdBy||'')||e.createdName?.trim()||'Unassigned';
   const actor=tag?.actor||source?.actor||((customer&&e.type!=='recovery')||e.submittedBy||(e.createdRole==='accountant'&&/^imran\b/i.test(recorder))?'Imran':recorder);
   const both=[oil.Combined,oil[channel]],brand=[zic.Combined,zic[channel]];
   function record(targets:ReturnType<typeof group>[],amount:Metrics){
    for(const g of targets)for(const m of [g.total,row(g.people,actor),row(g.days,e.date)])add(m,amount);
   }
   if(e.type==='recovery'){
    record(both,{...metrics(),receipts:e.amount});
    continue;
   }
   const refund=e.type==='sale-return';
   const all={...metrics(),sales:refund?0:e.amount,returns:refund?e.amount:0,invoices:refund?0:1,discount:refund?0:e.discountPaisa??0};
   const selected=metrics();
   let items:ReturnType<typeof itemSalesSummary>['items'];
   try{items=itemSalesSummary([e]).items;}catch{items=[];}
   if(!items.length)for(const g of [...both,...brand])g.missing++;
   for(const item of items){
    const p=catalog.get(item.productId),line=refund?undefined:e.items?.find(l=>l.productId===item.productId);
    const label=refund?e.returnInfo?.brandId:line?.brandName;
    const isZic=p?.brandId==='zic'||label?.trim().toLowerCase()==='zic';
    const size=line?.volumeMl??e.returnInfo?.newProduct?.volumeMl??p?.volumeMl;
    const pieces=item.soldPieces-item.returnedPieces;
    const value={...metrics(),sales:item.salesPaisa,returns:item.returnPaisa,discount:item.discountPaisa,pieces,ml:(size||0)*pieces};
    all.ml+=value.ml;all.pieces+=pieces;
    if(isZic)add(selected,value);
    for(const g of isZic?[...both,...brand]:both){
     if(!size&&(!p||p.kind==='fluid'))g.missing++;
     add(row(g.products,p?.name||item.name),value);
    }
   }
   record(both,all);
   if(selected.sales||selected.returns||selected.pieces){
    selected.invoices=refund?0:1;
    record(brand,selected);
   }
  }
  for(const [id,g] of [['oil',oil],['zic',zic]] as const)reports.set(id+'-'+month,{Combined:serialize(g.Combined),Distribution:serialize(g.Distribution),Wholesale:serialize(g.Wholesale)});
 }
 return reports;
}
