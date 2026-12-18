import type {Entry,Retailer} from './ledger';
export type EntryTypeFilter=''|'sale-return'|'adjustment'|'sale'|'cash-sale'|'recovery';
export type VerificationFilter=''|'verified'|'unverified';
export type CoordinatesFilter=''|'added'|'missing';
const coordinatePair=/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*,\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))$/;
export function hasRetailerCoordinates(location:string|undefined){
 const match=location?.trim().match(coordinatePair);
 return !!match&&Math.abs(Number(match[1]))<=90&&Math.abs(Number(match[2]))<=180;
}
export function matchesRetailerCoordinates(location:string|undefined,filter:CoordinatesFilter){
 return !filter||hasRetailerCoordinates(location)===(filter==='added');
}
export function matchesRetailerTags(retailer:Retailer,entries:Entry[],entryType:EntryTypeFilter,verification:VerificationFilter,accountIds:ReadonlySet<string>=new Set([retailer.id])){
 return (!entryType||entries.some(e=>e.status!=='cancelled'&&accountIds.has(e.retailerId)&&e.type===entryType))
  && (!verification||(verification==='verified'?retailer.balanceVerified===true:retailer.balanceVerified!==true));
}

export const MAX_INACTIVE_MONTHS=120;
export function inactivityCutoff(day:string,months:number){
 const target=new Date(day+'T00:00:00Z'),dayOfMonth=target.getUTCDate();
 target.setUTCDate(1);
 target.setUTCMonth(target.getUTCMonth()-months);
 const lastDay=new Date(target);
 lastDay.setUTCMonth(lastDay.getUTCMonth()+1,0);
 target.setUTCDate(Math.min(dayOfMonth,lastDay.getUTCDate()));
 return target.toISOString().slice(0,10);
}

export function lastRetailerTransaction(entries:readonly Entry[],day:string){
 let latest='';
 for(const entry of entries){
  if(entry.status!=='cancelled'&&entry.type!=='note-change'&&entry.date<=day&&entry.date>latest)latest=entry.date;
 }
 return latest;
}
