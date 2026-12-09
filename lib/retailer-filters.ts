import type {Entry,Retailer} from './ledger';
export type EntryTypeFilter=''|'sale-return'|'adjustment'|'sale'|'cash-sale'|'recovery';
export type VerificationFilter=''|'verified'|'unverified';
export function matchesRetailerTags(retailer:Retailer,entries:Entry[],entryType:EntryTypeFilter,verification:VerificationFilter,accountIds:ReadonlySet<string>=new Set([retailer.id])){
 return (!entryType||entries.some(e=>e.status!=='cancelled'&&accountIds.has(e.retailerId)&&e.type===entryType))
  && (!verification||(verification==='verified'?retailer.balanceVerified===true:retailer.balanceVerified!==true));
}
