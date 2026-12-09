import type {Retailer} from './ledger';
import {customerOpeningAmount,customerOpeningDate} from './customer-opening';
import {contactFields} from './retailer-contacts';
export const WALK_IN_CUSTOMER='Walk-in Customer';
export function isCustomer(account:Pick<Retailer,'accountType'>){return account.accountType==='customer';}
export function makeCustomer(input:{name:string;phone:string;openingAmount?:string;openingDate?:string},id:string):Retailer{
 const name=input.name.trim()||WALK_IN_CUSTOMER;if(name.length>200)throw Error('Customer name can have up to 200 characters.');
 const amount=customerOpeningAmount(input.openingAmount??''),date=customerOpeningDate(input.openingDate??'2026-11-28');
 const phone=input.phone.trim();return {id,accountType:'customer',name,...contactFields(phone?[{phone,name:''}]:[]),area:'',location:'',notes:'',asOf:date,opening:[amount,0,0,0],source:'manual'};
}
