import {validBusinessDate} from './expenses';
export type VendorAdjustment={pnl?:boolean;id:string;amount:number;date:string;reason:string};
export function adjustmentBalance(before:number,input:VendorAdjustment,openingDate='2026-11-28'){
 if(!Number.isSafeInteger(input.amount)||!input.amount||Math.abs(input.amount)>10000000000)throw Error('Enter a nonzero adjustment of up to Rs 100,000,000.');
 if(!input.reason.trim()||input.reason.trim().length>1000)throw Error('Enter a reason of up to 1,000 characters.');
 if(!validBusinessDate(input.date)||input.date<openingDate)throw Error('Choose a date between the opening date and today.');
 const after=before+input.amount;
 if(!Number.isSafeInteger(before)||!Number.isSafeInteger(after))throw Error('The vendor balance exceeds the supported range.');
 return after;
}
