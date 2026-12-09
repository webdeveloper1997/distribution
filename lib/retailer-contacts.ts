export type RetailerContact={phone:string;name:string};
export const MAX_CONTACTS=10;
type ContactAccount={phone:string;contacts?:RetailerContact[]};
// Missing contacts denotes a legacy record; an explicit empty list removes all phones.
export function retailerContacts(retailer:ContactAccount):RetailerContact[]{
 return retailer.contacts?.map(contact=>({...contact}))??(retailer.phone.trim()?[{phone:retailer.phone,name:''}]:[]);
}
export function contactFields(rows:RetailerContact[]){
 const contacts=rows.map(row=>({phone:row.phone.trim(),name:row.name.trim()})).filter(row=>row.phone||row.name);
 if(contacts.length>MAX_CONTACTS)throw Error(`Add up to ${MAX_CONTACTS} phone numbers per retailer.`);
 const seen=new Set<string>();
 for(const row of contacts){
  if(!row.phone)throw Error('Enter a phone number for each contact name, or remove that contact.');
  if(row.phone.length>40||row.name.length>100)throw Error('Phone numbers can have up to 40 characters and contact names up to 100.');
  const key=row.phone.replace(/[^\p{L}\p{N}]/gu,'').toLowerCase();
  if(seen.has(key))throw Error('This phone number is already listed.');seen.add(key);
 }
 return {phone:contacts[0]?.phone??'',contacts};
}
export function contactSearch(retailer:ContactAccount){return retailerContacts(retailer).map(contact=>`${contact.phone} ${contact.name}`).join(' ');}
