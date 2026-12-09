import {hasAdminPermissions} from './account-access';
import type {InventoryProduct,InventoryView,InventoryBrand} from './inventory';
import {projectStock,type pendingStock} from './provisional-stock';
import {productBook} from './trade-stock';
export type StockValue={valuePaisa:number;confirmedPaisa:number;products:number;pieces:number;excluded:number;confirmedExcluded:number;pendingProducts:number};
export type BrandStockValue=StockValue&{id:string;name:string};
const empty=():StockValue=>({valuePaisa:0,confirmedPaisa:0,products:0,pieces:0,excluded:0,confirmedExcluded:0,pendingProducts:0});
function sum(a:number,b:number){const value=a+b;if(!Number.isSafeInteger(value))throw Error('Inventory value exceeds the supported money range.');return value;}
export function inventoryValuation(products:(InventoryProduct|InventoryView)[],brands:InventoryBrand[],pending:ReturnType<typeof pendingStock>,role:string):{total:StockValue;brands:BrandStockValue[]}|null{
 if(!hasAdminPermissions(role))return null;
 const total=empty(),groups=new Map<string,BrandStockValue>(),unique=new Map<string,InventoryProduct|InventoryView>();
 for(const product of products)if((unique.get(product.id)?.version??-1)<=product.version)unique.set(product.id,product);
 for(const product of unique.values()){
  let row=groups.get(product.brandId);if(!row){row={...empty(),id:product.brandId,name:brands.find(b=>b.id===product.brandId)?.name??'Unknown brand'};groups.set(row.id,row);}
  const projection=projectStock(product,pending);let confirmed:number|null=null,current:number|null=null;
  if('costPaisa' in product){try{confirmed=projection.pending?productBook(product).totalCostPaisa:projection.valuePaisa;}catch{}current=projection.pending?projection.valuePaisa:confirmed;}else if(projection.quantityPieces===0&&!projection.pending)current=0;
  for(const target of [total,row]){target.products++;target.pieces=sum(target.pieces,projection.quantityPieces);if(projection.pending)target.pendingProducts++;if(current===null)target.excluded++;else target.valuePaisa=sum(target.valuePaisa,current);if(confirmed===null)target.confirmedExcluded++;else target.confirmedPaisa=sum(target.confirmedPaisa,confirmed);}
 }
 return {total,brands:[...groups.values()].sort((a,b)=>b.valuePaisa-a.valuePaisa||a.name.localeCompare(b.name))};
}
