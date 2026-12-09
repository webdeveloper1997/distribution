import {validBusinessDate} from './expenses';
import {parseAmount} from './ledger';
export type VendorOpening={amountPaisa:number;date:string};
export function validateVendorOpening(input:VendorOpening){if(!Number.isSafeInteger(input.amountPaisa)||input.amountPaisa===0||Math.abs(input.amountPaisa)>10000000000)throw Error('Enter a nonzero opening balance up to Rs 100,000,000.');if(!validBusinessDate(input.date)||input.date<'2026-11-28')throw Error('Choose an opening date from 28 November 2026 to today.');return input;}
export function parseVendorOpening(amount:string,direction:'payable'|'advance',date:string):VendorOpening|undefined{if(!amount.trim()||/^0+(\.0{1,2})?$/.test(amount.trim()))return undefined;return validateVendorOpening({amountPaisa:parseAmount(amount)*(direction==='advance'?-1:1),date});}
export function vendorOpeningEntryId(id:string){if(!id||id.includes('/'))throw Error('Select a valid vendor.');return '0000000000000-opening-'+id;}
