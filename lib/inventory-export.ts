import {locationQuantities,type StockScope} from './stock-locations';
import {packageWorkbook,main,xml} from './excel-workbook';
import {hasAdminPermissions} from './account-access';
import {inventoryForRole} from './staff-visibility';
import type {InventoryProduct,InventoryView,InventoryBrand} from './inventory';
import {projectStock,type pendingStock} from './provisional-stock';
import {ratioMoney} from './stock-trade';
export const STOCK_EXCEL_TYPE='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export type StockExportRow={name:string;pieces:number;costPaisa:number|null};
export function stockExportRows(products:(InventoryProduct|InventoryView)[],brands:InventoryBrand[],role:string,pending:ReturnType<typeof pendingStock>,includeCost=false,scope:StockScope='total'):StockExportRow[]{
 const allowed=inventoryForRole({products,brands},role),costs=includeCost&&hasAdminPermissions(role);
 return allowed.products.map(product=>{
  const brand=allowed.brands.find(b=>b.id===product.brandId)?.name??'',name=brand&&!product.name.toLowerCase().startsWith(brand.toLowerCase())?`${brand} ${product.name}`:product.name,projection=projectStock(product,pending);
  let costPaisa:number|null=null;
  if(costs&&'costPaisa' in product&&product.costBasis!=='unconfirmed'){
   if(projection.pending)costPaisa=projection.averageCostPaisa;
   else if(product.fifo&&product.quantityPieces>0)costPaisa=projection.averageCostPaisa;
   else if(product.costBasis==='piece')costPaisa=product.costPaisa;
   else if(product.piecesPerCarton)costPaisa=ratioMoney(product.costPaisa,product.piecesPerCarton);
  }
  return {name,pieces:locationQuantities(product,pending)[scope],costPaisa};
 }).filter(row=>scope==='total'||row.pieces!==0).sort((a,b)=>a.name.localeCompare(b.name));
}
export function stockWorkbook(rows:StockExportRow[],includeCost:boolean):Uint8Array<ArrayBuffer>{
 const end=(includeCost?'C':'B')+(rows.length+1),text=(ref:string,value:string,style=0)=>`<c r="${ref}" t="inlineStr" s="${style}"><is><t xml:space="preserve">${xml(value)}</t></is></c>`,number=(ref:string,value:number,style=0)=>{if(!Number.isFinite(value))throw Error('Invalid inventory number.');return `<c r="${ref}" s="${style}"><v>${value}</v></c>`;};
 const header='<row r="1" ht="26" customHeight="1">'+text('A1','Product name',1)+text('B1','Pieces',1)+(includeCost?text('C1','Cost per piece (PKR)',1):'')+'</row>';
 const body=rows.map((row,i)=>{if(!Number.isSafeInteger(row.pieces)||row.costPaisa!==null&&(!Number.isSafeInteger(row.costPaisa)||row.costPaisa<0))throw Error('Invalid inventory quantity or cost.');const r=i+2;return `<row r="${r}">`+text('A'+r,row.name)+number('B'+r,row.pieces)+(includeCost?(row.costPaisa===null?`<c r="C${r}" s="2"/>`:number('C'+r,row.costPaisa/100,2)):'')+'</row>';}).join('');
 return packageWorkbook('Current stock',`<worksheet xmlns="${main}"><dimension ref="A1:${end}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="20"/><cols><col min="1" max="1" width="65" customWidth="1"/><col min="2" max="2" width="15" customWidth="1"/>${includeCost?'<col min="3" max="3" width="24" customWidth="1"/>':''}</cols><sheetData>${header}${body}</sheetData><autoFilter ref="A1:${end}"/></worksheet>`);
}
export function stockExcelFile(rows:StockExportRow[],includeCost:boolean,date:string,scope:StockScope='total'){return new File([stockWorkbook(rows,includeCost)],`${scope==='total'?'Current-stock':scope==='office'?'Office-stock':'Warehouse-stock'}-${date}${includeCost?'-with-cost':''}.xlsx`,{type:STOCK_EXCEL_TYPE});}
export function downloadStockExcel(file:File){const url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download=file.name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
