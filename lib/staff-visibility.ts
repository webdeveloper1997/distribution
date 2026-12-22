import {hasAdminPermissions} from './account-access';
import type {Entry,Retailer} from './ledger';
export const ZIC_BRAND_ID='zic';
export function visibleRetailers(retailers:Retailer[],role:string){return hasAdminPermissions(role)?retailers:retailers.filter(r=>r.accountType!=='customer');}
export function visibleLedgerEntries(entries:Entry[],retailers:Retailer[],role:string){if(hasAdminPermissions(role))return entries;const allowed=new Set(visibleRetailers(retailers,role).map(r=>r.id));return entries.filter(e=>allowed.has(e.retailerId));}
export function inventoryForRole<T extends {products:{brandId:string}[];brands:{id:string}[]}>(inventory:T,_role:string):T{return inventory;}
