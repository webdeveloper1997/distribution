import {bookedAdjustment} from './pnl';
import {itemSalesSummary} from './dsr-item-sales';
import type {Entry} from './ledger';
import type {TradeLine} from './stock-trade';

export type CostRow={allocations?:{id:string;pieces:number;productId:string;costPaisa:number}[];entryId:string;revenuePaisa?:number;costPaisa?:number;revenueReversalPaisa?:number;cogsReversalPaisa?:number};
export type CatalogRow={brandId:string;volumeMl:number|null;name:string;kind:string};
export type Spend={categoryName:string;amount:number;status:string;id?:string;date?:string;description?:string;createdName?:string};
type ExpenseDetail=Required<Omit<Spend,'status'>>;
export type Purchase={kind:string;items?:TradeLine[];vendorId:string};
export type ReportInput={
 vendorEffect?:number;writeOff?:number;incentives?:number;attribution?:Map<string,string>;entries:Entry[];expenses:Spend[];costs:Map<string,CostRow>;catalog:Map<string,CatalogRow>;
 purchases:Purchase[];customers:Set<string>;staff:Map<string,string>;
};
const metrics=()=>({sold:0,returned:0,received:0,ml:0,zic:0,bought:0,zicBought:0,count:0});
type Metrics=ReturnType<typeof metrics>;
export function businessReport(data:ReportInput){
 const {entries,expenses,costs,catalog,purchases,customers,staff}=data;
 const total=metrics(),team=new Map<string,Metrics>(),products=new Map<string,Metrics>(),categories=new Map<string,number>();
 const issues:string[]=[],adjustments:Entry[]=[],invoices:Entry[]=[];
 const expenseDetails:ExpenseDetail[]=[];
 let cost=0,restored=0,spend=0,pending=0,unknown=0,unknownBrand=0;
 function row(map:Map<string,Metrics>,key:string){
  if(!map.has(key))map.set(key,metrics());
  return map.get(key)!;
 }
 const productNames=new Map<string,string>();
 function volume(id:string,name:string,pieces:number,ml:number|null|undefined,brand:string|undefined,buy:boolean,person?:Metrics){
  const product=catalog.get(id),size=ml??product?.volumeMl;
  if(!size||!Number.isSafeInteger(size)||size<1){
   if(!product||product.kind==='fluid')unknown+=Math.abs(pieces);
   return;
  }
  const label=brand?.trim()||product?.brandId;
  if(!label)unknownBrand+=Math.abs(pieces);
  const zic=label?.toLowerCase()==='zic'||product?.brandId==='zic';
  productNames.set(id,product?.name||name);
  for(const m of [total,row(products,id),person]){
   if(!m)continue;
   m[buy?'bought':'ml']+=size*pieces;
   if(zic)m[buy?'zicBought':'zic']+=size*pieces;
  }
 }
 const seen=new Set<string>();
 for(const e of entries){
  if(seen.has(e.id))continue;
  seen.add(e.id);
  if(e.status==='pending'){pending++;continue;}
  if(e.status!=='approved')continue;
  if(e.type==='adjustment'){adjustments.push(e);continue;}
  if(!['sale','cash-sale','sale-return','recovery'].includes(e.type))continue;
  const refund=e.type==='sale-return',sale=e.type==='sale'||e.type==='cash-sale';
  const recorder=staff.get(e.submittedBy||e.createdBy||'')||e.createdName?.trim()||'Unassigned';
  const owner=((sale||refund)&&customers.has(e.retailerId))||!!e.submittedBy||(e.createdRole==='accountant'&&/^imran\b/i.test(recorder))?'Imran':recorder;
  const person=row(team,data.attribution?.get(e.id)||owner);
  if(e.type==='recovery'){total.received+=e.amount;person.received+=e.amount;continue;}
  invoices.push(e);
  const c=costs.get(e.id),value=refund?c?.cogsReversalPaisa:c?.costPaisa;
  if(!c||c.entryId!==e.id||(refund?c.revenueReversalPaisa:c.revenuePaisa)!==e.amount||typeof value!=='number'||!Number.isSafeInteger(value)||value<0)issues.push(e.number||e.id);
  else if(refund)restored+=value;else cost+=value;
  if(refund){
   total.returned+=e.amount;person.returned+=e.amount;
   const r=e.returnInfo;
   if(r)volume(r.productId,r.productName,-r.quantityPieces,r.newProduct?.volumeMl,r.brandId,false,person);
   else unknown++;
  }else{
   total.sold+=e.amount;person.sold+=e.amount;total.count++;person.count++;
   if(!e.items?.length)unknown++;
   for(const l of e.items||[])volume(l.productId,l.name,l.quantityPieces,l.volumeMl,l.brandName,false,person);
  }
 }
 for(const p of purchases)if(p.kind==='purchase')for(const l of p.items||[])volume(l.productId,l.name,l.quantityPieces,l.volumeMl,l.brandName,true);
 for(const x of expenses){
  if(x.status==='pending')pending++;
  if(x.status!=='approved')continue;
  spend+=x.amount;categories.set(x.categoryName,(categories.get(x.categoryName)||0)+x.amount);
  expenseDetails.push({id:x.id??'',date:x.date??'',description:x.description??'',createdName:x.createdName??'',categoryName:x.categoryName,amount:x.amount});
 }
 const net=total.sold-total.returned,gross=issues.length?null:net-cost+restored;
 const accountEffect=adjustments.filter(bookedAdjustment).reduce((sum,e)=>sum+e.amount,0);
 const {vendorEffect=0,writeOff=0,incentives=0}=data;
 return {accountEffect,vendorEffect,writeOff,incentives,total,team,products,productNames,categories,expenseDetails,issues,adjustments,invoices,cost,restored,spend,pending,unknown,unknownBrand,net,gross,result:gross===null?null:gross-spend+accountEffect+vendorEffect-writeOff+incentives};
}

export function personalReport(entries:Entry[],uid:string,month:string,allowed?:Set<string>){
 const own=entries.filter(e=>e.createdBy===uid&&e.status==='approved'&&e.date.slice(0,7)===month);
 const volumes=new Map<string,number>();
 let received=0,sales=0,unverified=0;
 for(const e of own){
  if(e.type==='recovery'){received+=e.amount;continue;}
  if(e.type!=='sale'&&e.type!=='cash-sale')continue;
  if(!allowed)sales+=e.amount;
  if(!e.items?.length){unverified++;continue;}
  if(allowed){
   try{for(const item of itemSalesSummary([e]).items)if(allowed.has(item.productId))sales+=item.netSalesPaisa;}
   catch{unverified++;continue;}
  }
  for(const l of e.items){
   if(allowed&&!allowed.has(l.productId))continue;
   if(l.volumeMl)volumes.set(l.name,(volumes.get(l.name)||0)+l.volumeMl*l.quantityPieces);
  }
 }
 return {received,sales,volumes,unverified};
}
