import {stockLocation} from './stock-locations';
import type {Entry} from './ledger';
import type {InventoryFields} from './inventory';
import {cashAccountId,type CashAccountId} from './cash-accounts';
import {consumeFifo,fifoBook,type FifoAllocation} from './stock-trade';
export type ReturnInfo={stockLocation?:import('./stock-locations').StockLocation;newProduct?:Pick<InventoryFields,'categoryId'|'kind'|'volumeMl'|'piecesPerCarton'>;productId:string;productName:string;brandId:string;quantityPieces:number;sourceSaleId:string;settlement:'credit'|'refund';refundAccount:CashAccountId|'';condition:'resellable'|'damaged'};
export type ReturnDetails={stockCostPaisa:number|null;newProduct:InventoryFields|null};
export type ReturnUsage={pieces:number;creditPaisa:number;allocations:FifoAllocation[]};
export function validateReturn(info:ReturnInfo,amount:number){
 stockLocation(info.stockLocation);
 if(!info||!info.productId||info.productId.includes('/')||!info.productName.trim()||info.productName.length>200||!info.brandId||info.brandId.includes('/')||info.sourceSaleId.includes('/'))throw Error('Select a return product.');
 if(!Number.isSafeInteger(info.quantityPieces)||info.quantityPieces<1||info.quantityPieces>1000000)throw Error('Enter whole pieces between 1 and 1,000,000.');
 if(!Number.isSafeInteger(amount)||amount<1||amount>10000000000)throw Error('Enter a valid return credit amount.');
 if(!['credit','refund'].includes(info.settlement)||!['resellable','damaged'].includes(info.condition)|| (info.settlement==='refund'?!cashAccountId(info.refundAccount):info.refundAccount!==''))throw Error('Choose how to settle the return.');
 return info;
}
// Cumulative allocation gives the final partial return every remaining paisa.
export function originalReturnCredit(sale:Entry,productId:string,pieces:number,used:ReturnUsage={pieces:0,creditPaisa:0,allocations:[]}){
 const line=sale.items?.find(l=>l.productId===productId);if(!line||sale.itemsInvalid||sale.status==='pending'||sale.status==='cancelled'||!['sale','cash-sale'].includes(sale.type))throw Error('Choose a verified sale with product details.');
 if(!Number.isSafeInteger(pieces)||pieces<1||pieces+used.pieces>line.quantityPieces)throw Error('The return exceeds the pieces remaining on this invoice.');
 const gross=sale.items!.reduce((n,l)=>n+l.amount,0);let preceding=0;for(const row of sale.items!){if(row.productId===productId)break;preceding+=row.amount;}
 const share=(value:number,count:number,total:number)=>Number((BigInt(value)*BigInt(count)+BigInt(Math.floor(total/2)))/BigInt(total));
 const netLine=share(sale.amount,preceding+line.amount,gross)-share(sale.amount,preceding,gross);
 return share(netLine,used.pieces+pieces,line.quantityPieces)-used.creditPaisa;
}
export function returnAllocation(original:FifoAllocation[],used:FifoAllocation[],productId:string,pieces:number){
 const remaining=original.filter(a=>a.productId===productId).map(a=>{const prior=used.filter(u=>u.id===a.id);return {...a,pieces:a.pieces-prior.reduce((n,u)=>n+u.pieces,0),costPaisa:a.costPaisa-prior.reduce((n,u)=>n+u.costPaisa,0)};});
 return consumeFifo(fifoBook(remaining),pieces,productId);
}
export function returnEffect(entry:Entry){return entry.type==='sale-return'&&entry.returnInfo?.settlement==='credit'?-entry.amount:0;}

export function returnProductId(name:string,brand:string){let hash=0x6c62272e07bb014262b821756295c58dn;for(const c of brand+'|'+name.trim().toLowerCase().replace(/\s+/g,' ')){hash=BigInt.asUintN(128,(hash^BigInt(c.codePointAt(0)!))*0x1000000000000000000013bn);}return 'return-product-'+hash.toString(16).padStart(32,'0');}
