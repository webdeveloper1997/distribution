import {parseAmount} from './ledger';
import {tradeTotal,type TradeLine} from './stock-trade';
export function parseDiscount(value:string){const text=value.trim();if(!text||/^0+(\.0{1,2})?$/.test(text))return 0;return parseAmount(text);}
export function saleTotal(items:TradeLine[],discountPaisa=0){const subtotal=tradeTotal(items);if(!Number.isSafeInteger(discountPaisa)||discountPaisa<0||discountPaisa>=subtotal)throw Error('Discount must be zero or less than the bill subtotal.');return subtotal-discountPaisa;}
