import type {Entry,Retailer} from './ledger';
import {accountIds} from './retailer-merge';
export type RunningBalance={balance:number;pending:boolean};
export function retailerEntryEffect(entry:Entry){
 if(entry.status==='cancelled')return 0;
 if(entry.type==='sale'||entry.type==='adjustment')return entry.amount;
 if(entry.type==='recovery'||entry.type==='sale-return'&&entry.returnInfo?.settlement==='credit')return -entry.amount;
 return 0;
}
// Build the complete timeline before applying any display limit.
export function retailerRunningBalances(retailer:Retailer,entries:Entry[],directory:ReadonlyMap<string,Retailer>){
 const ids=accountIds(retailer,directory);
 const events:{date:string;order:string;entry?:Entry;opening?:number}[]=[];
 for(const id of ids){
  const account=directory.get(id)??retailer;
  if(!account.mergeSourceIds?.length)events.push({date:account.asOf,order:'',opening:account.opening.reduce((sum,n)=>sum+n,0)});
 }
 for(const entry of new Map(entries.filter(e=>ids.has(e.retailerId)).map(e=>[e.id,e])).values())events.push({date:entry.date,order:entry.createdAt+'\0'+entry.id,entry});
 events.sort((a,b)=>a.date.localeCompare(b.date)||a.order.localeCompare(b.order));
 const balances=new Map<string,RunningBalance>();let balance=0,pending=false;
 for(const event of events){
  if(!event.entry){balance+=event.opening??0;continue;}
  const effect=retailerEntryEffect(event.entry);balance+=effect;
  if(effect&&event.entry.status==='pending')pending=true;
  balances.set(event.entry.id,{balance,pending});
 }
 return balances;
}
