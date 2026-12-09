import {parseAmount,today,type Retailer} from './ledger';
import {recorderName} from './document-numbers';
import type {AccountProfile} from './account-access';

export type CustomerOpeningRecord={amountPaisa:number;date:string;createdBy:string;createdName:string;createdAt:unknown};
export function customerOpeningAmount(value:string){const text=value.trim();return !text||/^0+(\.0{1,2})?$/.test(text)?0:parseAmount(text);}
export function customerOpeningDate(value:string){if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<'2026-11-28'||value>today()||!Number.isFinite(Date.parse(value+'T12:00:00Z'))||new Date(value+'T12:00:00Z').toISOString().slice(0,10)!==value)throw Error('Choose an opening date from 28 November 2026 to today.');return value;}
export function customerOpeningRecord(profile:AccountProfile,amountPaisa:number,date:string,createdAt:unknown):CustomerOpeningRecord{
 if(!Number.isSafeInteger(amountPaisa)||amountPaisa<1||amountPaisa>10000000000)throw Error('Enter a positive opening receivable up to Rs 100,000,000.');
 return {amountPaisa,date:customerOpeningDate(date),createdBy:profile.uid,createdName:recorderName(profile),createdAt};
}
export function canSetCustomerOpening(customer:Retailer){return customer.accountType==='customer'&&!customer.deletedAt&&!customer.mergedInto&&!customer.customerOpening&&customer.opening.length===4&&customer.opening.every(amount=>amount===0);}
