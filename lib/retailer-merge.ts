import {isCustomer} from './customers';
import {tagIds} from './retailer-tags';
import {contactFields,retailerContacts,type RetailerContact} from './retailer-contacts';
import type {Retailer} from './ledger';
import {ledgerVersion} from './ledger-sync';

export const MAX_MERGE_ACCOUNTS=8;
export function accountIds(retailer:Retailer,directory:ReadonlyMap<string,Retailer>):Set<string>{
 const ids=new Set<string>();
 function visit(account:Retailer){if(ids.has(account.id))throw Error('Circular or repeated merged account.');ids.add(account.id);for(const id of account.mergeSourceIds||[]){const child=directory.get(id);if(!child)throw Error('Original account is missing: '+id);visit(child);}}
 visit(retailer);return ids;
}
export function canonicalRetailerId(id:string,directory:ReadonlyMap<string,Retailer>){
 const seen=new Set<string>();let current=id;
 while(directory.get(current)?.mergedInto){if(seen.has(current))throw Error('Circular retailer merge.');seen.add(current);current=directory.get(current)!.mergedInto!;}
 return current;
}
export function mergedContactDetails(sources:Retailer[],primaryId:string,keepAll=false){
 const primary=sources.find(r=>r.id===primaryId);if(!primary)throw Error('Choose which retailer’s area and address to use.');
 if(!keepAll)return {...contactFields(retailerContacts(primary)),notes:primary.notes??''};
 const combined=new Map<string,{contact:RetailerContact;names:Set<string>}>();
 // Keep the preferred account first, including its phone-number formatting.
 for(const source of [primary,...sources.filter(r=>r.id!==primaryId)])for(const row of retailerContacts(source)){
  const key=row.phone.replace(/[^\p{L}\p{N}]/gu,'').toLowerCase();
  const saved=combined.get(key)??{contact:{phone:row.phone,name:''},names:new Set<string>()};
  if(row.name.trim())saved.names.add(row.name.trim());combined.set(key,saved);
 }
 const contacts=contactFields([...combined.values()].map(({contact,names})=>({...contact,name:[...names].join(' / ')})));
 const notes=sources.map(source=>[source.name,source.area?'Area: '+source.area:'',source.location?'Address: '+source.location:'',source.notes??''].filter(Boolean).join('\n')).join('\n\n');
 if(notes.length>20000)throw Error('Combined contact notes are too long. Keep one retailer’s details instead; original details remain in history.');
 return {...contacts,notes};
}
export function makeMergedRetailer(name:string,sources:Retailer[],id:string,primaryId:string,date:string,keepAllContacts=false){
 const trimmed=name.trim();if(!trimmed||trimmed.length>200)throw Error('Enter a name for the merged retailer (up to 200 characters).');
 if(sources.length<2||sources.length>MAX_MERGE_ACCOUNTS)throw Error(`Select between 2 and ${MAX_MERGE_ACCOUNTS} retailers.`);
 if(new Set(sources.map(r=>r.id)).size!==sources.length||sources.some(r=>r.id===id))throw Error('Select distinct retailer accounts.');
 if(sources.some(isCustomer))throw Error('Customers cannot be merged with retailers.');
 if(sources.some(r=>r.deletedAt))throw Error('Restore deleted retailers before merging.');
 if(sources.some(r=>r.mergedInto))throw Error('An account was already merged. Refresh the list and select its current account.');
 if(sources.some(r=>r.asOf>date))throw Error('An account has an opening date after the merge date.');
 const primary=sources.find(r=>r.id===primaryId);if(!primary)throw Error('Choose which retailer’s contact details to keep.');
 return {id,name:trimmed,tagIds:tagIds(sources.flatMap(source=>source.tagIds??[])),area:primary.area,...mergedContactDetails(sources,primaryId,keepAllContacts),location:primary.location,asOf:date,opening:[0,0,0,0],source:'merged' as const,mergeSourceIds:sources.map(r=>r.id),balanceVerified:false};
}
export function sameMergeSource(current:Retailer,expected:Retailer){
 const profile=(r:Retailer)=>[r.name,r.area,r.phone,r.contacts,r.location,r.notes,r.asOf,r.opening,r.balanceVerified,r.mergedInto,r.mergeSourceIds,r.tagIds,r.deletedAt];
 return JSON.stringify(profile(current))===JSON.stringify(profile(expected))&&ledgerVersion(current.ledgerUpdatedAt)===ledgerVersion(expected.ledgerUpdatedAt);
}
