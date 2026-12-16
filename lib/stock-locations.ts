import type {InventoryProduct,InventoryView} from './inventory';
import type {pendingStock} from './provisional-stock';
export type StockLocation='warehouse'|'office';
export type StockScope='total'|StockLocation;
export function stockLocation(value:unknown):StockLocation{
 if(value===undefined)return 'warehouse';
 if(value!=='warehouse'&&value!=='office')throw Error('Choose Office or Warehouse.');
 return value;
}
export function locationQuantities(product:Pick<InventoryView,'id'|'quantityPieces'|'officePieces'>,pending?:ReturnType<typeof pendingStock>){
 let office=product.officePieces??0,total=product.quantityPieces;
 const inbound=pending?.get(product.id)?.incoming;
 if(inbound){office+=inbound.office;total+=inbound.pieces;}
 for(const entry of pending?.get(product.id)?.entries??[]){
  if(entry.type==='sale-return'){
   const info=entry.returnInfo!;total+=info.quantityPieces;
   if(stockLocation(info.stockLocation)==='office')office+=info.quantityPieces;
  }else{
   const line=entry.items?.find(row=>row.productId===product.id);if(!line)continue;
   total-=line.quantityPieces;if(stockLocation(line.stockLocation)==='office')office-=line.quantityPieces;
  }
 }
 return {total,office,warehouse:total-office};
}
export function officeAfter(product:Pick<InventoryProduct,'quantityPieces'|'officePieces'>,nextTotal:number,delta:number){
 const office=(product.officePieces??0)+delta,warehouse=nextTotal-office;
 if(!Number.isSafeInteger(office)||office<0||warehouse<0)throw Error('Insufficient stock at the selected location. Check Office and Warehouse quantities or transfer stock first.');
 return office;
}
export function validateOfficePieces(total:number,office:number){
 if(!Number.isSafeInteger(office)||office<0||office>Math.max(0,total))throw Error('Office pieces must be a whole number between zero and total stock.');
 return office;
}
