import type {Entry} from './ledger';
import type {InventoryProduct,InventoryView} from './inventory';
import {averageCost,productBook} from './trade-stock';
import {consumeFifo} from './stock-trade';
export function pendingStock(entries:Entry[]){
 const byId=new Map<string,Entry>();for(const entry of entries)byId.set(entry.id,entry);
 const pending=[...byId.values()].filter(entry=>entry.status==='pending'&&!entry.itemsInvalid&&(entry.type==='sale-return'||entry.type==='sale'||entry.type==='cash-sale')).sort((a,b)=>a.date.localeCompare(b.date)||a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id));
 const products=new Map<string,{pieces:number;entries:Entry[]}>();
 for(const entry of pending){if(entry.type==='sale-return'){if(entry.returnInfo?.condition==='resellable'){const id=entry.returnInfo.productId,current=products.get(id)??{pieces:0,entries:[]};current.pieces-=entry.returnInfo.quantityPieces;current.entries.push(entry);products.set(id,current);}continue;}for(const line of entry.items??[]){const current=products.get(line.productId)??{pieces:0,entries:[]};current.pieces+=line.quantityPieces;current.entries.push(entry);products.set(line.productId,current);}
 }return products;
}
export type StockProjection={quantityPieces:number;pendingPieces:number;pending:boolean;valuePaisa:number|null;averageCostPaisa:number|null;costUnavailable:boolean};
export function projectStock(product:InventoryProduct|InventoryView,pending:ReturnType<typeof pendingStock>):StockProjection{
 const reservation=pending.get(product.id),pendingPieces=reservation?.pieces??0,result:StockProjection={quantityPieces:product.quantityPieces-pendingPieces,pendingPieces,pending:!!reservation,valuePaisa:null,averageCostPaisa:null,costUnavailable:false};
 if('costPaisa' in product){try{let book=productBook(product);for(const entry of reservation?.entries??[]){if(entry.type==='sale-return'){result.costUnavailable=true;continue;}const line=entry.items!.find(row=>row.productId===product.id)!;book=consumeFifo(book,line.quantityPieces,product.id).book;}if(!result.costUnavailable){result.valuePaisa=book.totalCostPaisa;result.averageCostPaisa=averageCost(book);}}catch{result.costUnavailable=true;}}
 return result;
}
