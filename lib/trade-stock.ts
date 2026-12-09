import {appendFifo,consumeFifo,fifoBook,stockPieces,ratioMoney,type FifoBook} from './stock-trade';
import {inventoryValue,type InventoryProduct} from './inventory';
export function productBook(product:InventoryProduct):FifoBook{
 const book=product.fifo??fifoBook(product.quantityPieces?[{id:'opening-'+product.id,date:'2026-11-28',order:'0000',pieces:product.quantityPieces,costPaisa:inventoryValue(product)??-1}]:[]);
 if(product.quantityPieces<0||stockPieces(book)!==product.quantityPieces)throw Error('Correct opening stock before using this product in a sale.');
 const normalized=fifoBook(book.layers);if(product.fifo&&normalized.totalCostPaisa!==product.fifo.totalCostPaisa)throw Error('The FIFO stock value needs reconciliation before posting.');return normalized;
}
export function averageCost(book:FifoBook){const quantity=stockPieces(book);return quantity?ratioMoney(book.totalCostPaisa,quantity):0;}
export function correctedStock(product:InventoryProduct,quantity:number,costPaisa:number,id:string,date:string){
 let book=productBook(product);const difference=quantity-product.quantityPieces;
 if(difference>0){if(costPaisa<1)throw Error('Enter a positive per-piece cost for additional found stock.');book=appendFifo(book,{id,date,order:new Date().toISOString(),pieces:difference,costPaisa:difference*costPaisa});}
 if(difference<0)book=consumeFifo(book,-difference,product.id).book;
 if(!difference&&quantity&&costPaisa!==product.costPaisa)throw Error('Existing FIFO costs cannot be overwritten. Record a purchase or an explained stock correction.');
 return book;
}
