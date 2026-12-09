import {contactFields,type RetailerContact} from './retailer-contacts';
import {parseAmount,today,type Retailer} from './ledger';
export type NewRetailerInput={name:string;area:string;phone:string;contacts?:RetailerContact[];location:string;notes:string;asOf:string;opening:string[]};
const normalize=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const identity=(name:string,area:string)=>normalize(name.replace(/\(([^)]*)\)/g,(whole,inside)=>normalize(inside)===normalize(area)?'':whole))+'|'+normalize(area);
export function makeRetailer(input:NewRetailerInput,id:string,existing:Retailer[]):Retailer{
 const name=input.name.trim(),area=input.area.trim();
 if(!name||name.length>200)throw Error('Enter a retailer name (up to 200 characters).');
 if(area.length>200||input.phone.trim().length>40||input.location.trim().length>1000||input.notes.trim().length>20000)throw Error('One of the contact fields is too long.');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(input.asOf)||!Number.isFinite(Date.parse(input.asOf+'T00:00:00Z'))||new Date(input.asOf+'T00:00:00Z').toISOString().slice(0,10)!==input.asOf||input.asOf>today())throw Error('Choose a valid retailer start date, no later than today.');
 if(input.opening.length!==4)throw Error('Enter the four aging balances.');
 const opening=input.opening.map(v=>!v.trim()||/^0+(\.0{1,2})?$/.test(v.trim())?0:parseAmount(v.trim()));
 if(opening.reduce((n,v)=>n+v,0)>10000000000)throw Error('Total opening balance must be at most Rs 100,000,000.');
 if(existing.some(r=>identity(r.name,r.area)===identity(name,area)))throw Error('A retailer with this name and area already exists. Open or restore that account, or include the branch in the name.');
 return {id,name,area,...contactFields(input.contacts??(input.phone.trim()?[{phone:input.phone,name:''}]:[])),location:input.location.trim(),notes:input.notes.trim(),asOf:input.asOf,opening,source:'manual'};
}
