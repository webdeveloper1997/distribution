import {parseUnitPrice,preciseLineAmount} from './price-input';
import {stockLocation,type StockLocation} from './stock-locations';
export const MAX_TRADE_LINES=8;
export type TradeLine={stockLocation?:StockLocation;brandName?:string;productId:string;name:string;piecesPerCarton:number;volumeMl:number|null;quantityPieces:number;priceBasis:'piece'|'carton';pricePaisa:number;unitPrice?:string;amount:number};
export type FifoLayer={id:string;date:string;pieces:number;costPaisa:number;order?:string};
export type FifoBook={layers:FifoLayer[];totalCostPaisa:number};
export type FifoAllocation=FifoLayer&{productId:string};
export function ratioMoney(numerator:number,denominator:number){if(!Number.isSafeInteger(numerator)||!Number.isSafeInteger(denominator)||denominator<1)throw Error('Invalid monetary ratio.');return Number((BigInt(numerator)+BigInt(Math.floor(denominator/2)))/BigInt(denominator));}
function proportionalMoney(amount:number,pieces:number,total:number){const result=Number((BigInt(amount)*BigInt(pieces)+BigInt(Math.floor(total/2)))/BigInt(total));if(!Number.isSafeInteger(result))throw Error('Allocated cost exceeds the money range.');return result;}
export function makeTradeLine(input:Omit<TradeLine,'amount'>):TradeLine{
 if(!input.productId||input.productId.includes('/')||!input.name.trim()||input.name.length>200)throw Error('Select an inventory product.');
 if(input.volumeMl!==null&&(!Number.isSafeInteger(input.volumeMl)||input.volumeMl<1||input.volumeMl>1000000))throw Error('Confirm the bottle volume.');
 if(input.brandName!==undefined&&(typeof input.brandName!=='string'||input.brandName.length>100))throw Error('Check the product brand.');
 if(!Number.isSafeInteger(input.quantityPieces)||input.quantityPieces<1||input.quantityPieces>1000000)throw Error('Enter whole pieces between 1 and 1,000,000.');
 if(!Number.isSafeInteger(input.piecesPerCarton)||input.piecesPerCarton<1||input.piecesPerCarton>10000)throw Error('Confirm the product carton size first.');
 const exact=input.unitPrice!==undefined?parseUnitPrice(input.unitPrice):null;
 if(!['piece','carton'].includes(input.priceBasis)||!Number.isSafeInteger(input.pricePaisa)||input.pricePaisa<(exact?0:1)||input.pricePaisa>10000000000)throw Error('Enter a positive price.');
 if(exact&&exact.pricePaisa!==input.pricePaisa)throw Error('Unit price changed. Recalculate the line.');
 if(!exact&&!Number.isSafeInteger(input.quantityPieces*input.pricePaisa))throw Error('Line amount is too large.');
 const divisor=input.priceBasis==='carton'?input.piecesPerCarton:1,amount=exact?preciseLineAmount(exact.unitPrice,input.quantityPieces,divisor):ratioMoney(input.quantityPieces*input.pricePaisa,divisor);
 if(amount<1||amount>10000000000)throw Error('Line total is outside the supported amount range.');
 const location=stockLocation(input.stockLocation);
 return {...(input.stockLocation!==undefined?{stockLocation:location}:{}),productId:input.productId,name:input.name,piecesPerCarton:input.piecesPerCarton,volumeMl:input.volumeMl,quantityPieces:input.quantityPieces,priceBasis:input.priceBasis,pricePaisa:input.pricePaisa,amount,...(exact?{unitPrice:exact.unitPrice}:{}),...(input.brandName!==undefined?{brandName:input.brandName}:{})};
}
export function tradeTotal(lines:TradeLine[]){
 if(!lines.length||lines.length>MAX_TRADE_LINES||new Set(lines.map(line=>line.productId)).size!==lines.length)throw Error(`Choose 1–${MAX_TRADE_LINES} distinct products.`);
 let total=0;for(const line of lines){if(makeTradeLine(line).amount!==line.amount)throw Error('A line total changed. Recalculate the bill.');total+=line.amount;}
 if(!Number.isSafeInteger(total)||total>10000000000)throw Error('Invoice total exceeds the supported range.');return total;
}
export function fifoBook(layers:FifoLayer[]):FifoBook{
 for(const layer of layers)if(!Number.isSafeInteger(layer.pieces)||layer.pieces<0||!Number.isSafeInteger(layer.costPaisa)||layer.costPaisa<0||(!layer.pieces&&layer.costPaisa))throw Error('Invalid FIFO layer quantities or value.');
 const active=layers.filter(layer=>layer.pieces>0).map(layer=>({...layer})).sort((a,b)=>a.date.localeCompare(b.date)||(a.order??a.id).localeCompare(b.order??b.id)||a.id.localeCompare(b.id));
 if(active.length>200||new Set(active.map(l=>l.id)).size!==active.length)throw Error('Stock lot limit or duplicate lot detected.');
 for(const layer of active)if(!layer.id||!/^\d{4}-\d{2}-\d{2}$/.test(layer.date)||!Number.isSafeInteger(layer.pieces)||!Number.isSafeInteger(layer.costPaisa)||layer.costPaisa<0)throw Error('Invalid FIFO layer.');
 const totalCostPaisa=active.reduce((sum,layer)=>sum+layer.costPaisa,0);if(!Number.isSafeInteger(totalCostPaisa))throw Error('Stock cost is too large.');return {layers:active,totalCostPaisa};
}
export function consumeFifo(book:FifoBook,quantity:number,productId:string){
 if(!Number.isSafeInteger(quantity)||quantity<1)throw Error('Enter a positive whole stock quantity.');
 let left=quantity,costPaisa=0;const allocations:FifoAllocation[]=[],layers:FifoLayer[]=[];
 for(const layer of fifoBook(book.layers).layers){const used=Math.min(left,layer.pieces),cost=used===layer.pieces?layer.costPaisa:proportionalMoney(layer.costPaisa,used,layer.pieces);if(used){allocations.push({...layer,productId,pieces:used,costPaisa:cost});costPaisa+=cost;left-=used;}if(layer.pieces>used)layers.push({...layer,pieces:layer.pieces-used,costPaisa:layer.costPaisa-cost});}
 if(left)throw Error('Insufficient approved stock. Purchase or correct stock before approving this sale.');
 return {book:fifoBook(layers),costPaisa,allocations};
}
export function restoreFifo(book:FifoBook,allocations:FifoAllocation[]){const layers=book.layers.map(l=>({...l}));for(const allocation of allocations){const found=layers.find(l=>l.id===allocation.id);if(found){found.pieces+=allocation.pieces;found.costPaisa+=allocation.costPaisa;}else{const {productId:_,...layer}=allocation;layers.push(layer);}}return fifoBook(layers);}
export function appendFifo(book:FifoBook,layer:FifoLayer){return fifoBook([...book.layers,layer]);}
export function stockPieces(book:FifoBook){return book.layers.reduce((sum,layer)=>sum+layer.pieces,0);}
export function documentNumber(type:'sale'|'cash-sale'|'recovery'|'purchase'|'vendor-payment',id:string,date:string){return `${type==='recovery'?'REC':type==='purchase'?'PUR':type==='vendor-payment'?'VP':'INV'}-${date.replaceAll('-','')}-${id}`;}
