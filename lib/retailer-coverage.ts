import type {Entry,Retailer} from './ledger';
import {canonicalRetailerId} from './retailer-merge';

export function retailerCoverage(entries:readonly Entry[],directory:ReadonlyMap<string,Retailer>,from:string,to:string){
 const active=new Set([...directory.values()].filter(r=>!r.deletedAt&&!r.mergedInto&&r.accountType!=='customer').map(r=>r.id));
 const sales=new Set<string>(),recoveries=new Set<string>();
 for(const entry of entries){
  if(entry.status!=='approved'||entry.date<from||entry.date>to)continue;
  const activity=entry.type==='sale'||entry.type==='cash-sale'?sales:entry.type==='recovery'?recoveries:null;
  if(!activity)continue;
  const id=canonicalRetailerId(entry.retailerId,directory);
  if(active.has(id))activity.add(id);
 }
 let both=0;
 for(const id of sales)if(recoveries.has(id))both++;
 const touched=sales.size+recoveries.size-both;
 return {active:active.size,touched,both,saleOnly:sales.size-both,recoveryOnly:recoveries.size-both,untouched:active.size-touched};
}
