import {hasAdminPermissions} from './account-access';
import {inventoryForRole} from './staff-visibility';
import type {InventoryProduct,InventoryView,InventoryBrand} from './inventory';
import {projectStock,type pendingStock} from './provisional-stock';
import {ratioMoney} from './stock-trade';
export const STOCK_EXCEL_TYPE='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export type StockExportRow={name:string;pieces:number;costPaisa:number|null};
export function stockExportRows(products:(InventoryProduct|InventoryView)[],brands:InventoryBrand[],role:string,pending:ReturnType<typeof pendingStock>,includeCost=false):StockExportRow[]{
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
  return {name,pieces:projection.quantityPieces,costPaisa};
 }).sort((a,b)=>a.name.localeCompare(b.name));
}
const xml=(value:string)=>value.replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
const encoder=new TextEncoder(),declaration='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',main='http://schemas.openxmlformats.org/spreadsheetml/2006/main',rels='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
// Small browser-only, uncompressed ZIP/OOXML package. No library/network request
// or database write is needed. Text cells are explicitly inline strings, never formulas.
function zip(files:Record<string,string>):Uint8Array<ArrayBuffer>{
 const chunks:Uint8Array[]=[],central:Uint8Array[]=[];let offset=0;
 const crc=(bytes:Uint8Array)=>{let n=0xffffffff;for(const byte of bytes){n^=byte;for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);}return(n^0xffffffff)>>>0;};
 for(const [path,content] of Object.entries(files)){
  const name=encoder.encode(path),data=encoder.encode(declaration+content),checksum=crc(data),local=new Uint8Array(30+name.length),v=new DataView(local.buffer);
  v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint16(12,33,true);v.setUint32(14,checksum,true);v.setUint32(18,data.length,true);v.setUint32(22,data.length,true);v.setUint16(26,name.length,true);local.set(name,30);
  const directory=new Uint8Array(46+name.length),d=new DataView(directory.buffer);d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(8,0x800,true);d.setUint16(14,33,true);d.setUint32(16,checksum,true);d.setUint32(20,data.length,true);d.setUint32(24,data.length,true);d.setUint16(28,name.length,true);d.setUint32(42,offset,true);directory.set(name,46);
  chunks.push(local,data);central.push(directory);offset+=local.length+data.length;
 }
 const size=central.reduce((sum,bytes)=>sum+bytes.length,0),end=new Uint8Array(22),e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,central.length,true);e.setUint16(10,central.length,true);e.setUint32(12,size,true);e.setUint32(16,offset,true);
 const output=new Uint8Array(offset+size+end.length);let cursor=0;for(const bytes of [...chunks,...central,end]){output.set(bytes,cursor);cursor+=bytes.length;}return output;
}
export function stockWorkbook(rows:StockExportRow[],includeCost:boolean):Uint8Array<ArrayBuffer>{
 const end=(includeCost?'C':'B')+(rows.length+1),text=(ref:string,value:string,style=0)=>`<c r="${ref}" t="inlineStr" s="${style}"><is><t xml:space="preserve">${xml(value)}</t></is></c>`,number=(ref:string,value:number,style=0)=>{if(!Number.isFinite(value))throw Error('Invalid inventory number.');return `<c r="${ref}" s="${style}"><v>${value}</v></c>`;};
 const header='<row r="1" ht="26" customHeight="1">'+text('A1','Product name',1)+text('B1','Pieces',1)+(includeCost?text('C1','Cost per piece (PKR)',1):'')+'</row>';
 const body=rows.map((row,i)=>{if(!Number.isSafeInteger(row.pieces)||row.costPaisa!==null&&(!Number.isSafeInteger(row.costPaisa)||row.costPaisa<0))throw Error('Invalid inventory quantity or cost.');const r=i+2;return `<row r="${r}">`+text('A'+r,row.name)+number('B'+r,row.pieces)+(includeCost?(row.costPaisa===null?`<c r="C${r}" s="2"/>`:number('C'+r,row.costPaisa/100,2)):'')+'</row>';}).join('');
 return zip({
  '[Content_Types].xml':`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
  '_rels/.rels':`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rels}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  'xl/workbook.xml':`<workbook xmlns="${main}" xmlns:r="${rels}"><sheets><sheet name="Current stock" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels':`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rels}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${rels}/styles" Target="styles.xml"/></Relationships>`,
  'xl/styles.xml':`<styleSheet xmlns="${main}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF365634"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
  'xl/worksheets/sheet1.xml':`<worksheet xmlns="${main}"><dimension ref="A1:${end}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="20"/><cols><col min="1" max="1" width="65" customWidth="1"/><col min="2" max="2" width="15" customWidth="1"/>${includeCost?'<col min="3" max="3" width="24" customWidth="1"/>':''}</cols><sheetData>${header}${body}</sheetData><autoFilter ref="A1:${end}"/></worksheet>`
 });
}
export function stockExcelFile(rows:StockExportRow[],includeCost:boolean,date:string){return new File([stockWorkbook(rows,includeCost)],`Current-stock-${date}${includeCost?'-with-cost':''}.xlsx`,{type:STOCK_EXCEL_TYPE});}
export function downloadStockExcel(file:File){const url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download=file.name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
