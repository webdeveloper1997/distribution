import {test} from 'node:test';
import assert from 'node:assert/strict';
import {stockExportRows,stockWorkbook,stockExcelFile,STOCK_EXCEL_TYPE} from '../lib/inventory-export';
import {pendingStock} from '../lib/provisional-stock';
import type {InventoryProduct} from '../lib/inventory';
import type {Entry} from '../lib/ledger';
const brands=[{id:'zic',name:'ZIC',categoryId:''},{id:'s-oil',name:'S-Oil',categoryId:''}];
const product=(changes:Partial<InventoryProduct>={}):InventoryProduct=>({id:'oil',name:'X7 1L',brandId:'zic',categoryId:'',kind:'fluid',volumeMl:1000,piecesPerCarton:12,quantityPieces:10,costPaisa:12345,costBasis:'piece',inventoryVerified:true,reviewNote:'private note',source:null,version:1,lastMovementId:'',createdBy:'admin',updatedBy:'admin',...changes});
function parts(bytes:Uint8Array){const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),files=new Map<string,string>();let p=0;while(view.getUint32(p,true)===0x04034b50){const size=view.getUint32(p+18,true),length=view.getUint16(p+26,true),extra=view.getUint16(p+28,true),start=p+30+length+extra;files.set(new TextDecoder().decode(bytes.subarray(p+30,p+30+length)),new TextDecoder().decode(bytes.subarray(start,start+size)));p=start+size;}assert.equal(view.getUint32(p,true),0x02014b50);assert.equal(view.getUint32(bytes.length-22,true),0x06054b50);return files;}
test('full stock exports beyond display pagination, with explicit branded names and optional private costs',()=>{
 const products=Array.from({length:60},(_,n)=>product({id:String(n),name:'Oil '+n}));
 for(const role of ['admin','accountant']){const basic=stockExportRows(products,brands,role,new Map());assert.equal(basic.length,60);assert.ok(basic.every(p=>p.costPaisa===null&&p.name.startsWith('ZIC ')));const priced=stockExportRows(products,brands,role,new Map(),true);assert.ok(priced.every(p=>p.costPaisa===12345));}
});
test('staff exports never include costs even when supplied private objects and a forced include-cost flag; Hassan exports only ZIC',()=>{
 const products=[product(),product({id:'secret',brandId:'s-oil',name:'Other oil'})];
 for(const role of ['salesman','zic-salesperson']){const rows=stockExportRows(products,brands,role,new Map(),true);assert.ok(rows.every(p=>p.costPaisa===null));assert.equal(rows.length,role==='zic-salesperson'?1:2);}
});
test('exports project pending sales and resellable returns, including provisional new products',()=>{
 const entries=[{id:'s',status:'pending',type:'sale',date:'2026-12-04',createdAt:'1',items:[{productId:'oil',quantityPieces:3}]},{id:'r',status:'pending',type:'sale-return',date:'2026-12-04',createdAt:'2',returnInfo:{productId:'new',condition:'resellable',quantityPieces:4}}] as Entry[];
 const rows=stockExportRows([product(),product({id:'new',quantityPieces:0})],brands,'admin',pendingStock(entries),true);assert.equal(rows.find(r=>r.pieces===7)?.costPaisa,12345);assert.equal(rows.find(r=>r.pieces===4)?.costPaisa,null);
});
test('costs normalize carton prices, use FIFO average, preserve zero and leave unknown costs blank',()=>{
 const input=[product({id:'carton',name:'Carton',costBasis:'carton',costPaisa:120000}),product({id:'fifo',name:'FIFO',costPaisa:1,fifo:{layers:[{id:'a',date:'2026-12-01',pieces:10,costPaisa:150000}],totalCostPaisa:150000}}),product({id:'unknown',name:'Unknown',costBasis:'unconfirmed'}),product({id:'zero',name:'Zero',costPaisa:0})];
 const rows=stockExportRows(input,brands,'admin',new Map(),true);assert.deepEqual(rows.map(r=>r.costPaisa),[10000,15000,null,0]);
});
test('real XLSX contains only requested columns, numeric quantities/costs and literal escaped text',()=>{
 const rows=[{name:'=SUM(A1) & <Oil> "آئل"\u0001',pieces:77,costPaisa:24073},{name:'Unconfirmed',pieces:0,costPaisa:null}];
 const basic=parts(stockWorkbook(rows,false)),priced=parts(stockWorkbook(rows,true)),sheet=priced.get('xl/worksheets/sheet1.xml')!;
 assert.equal(priced.size,6);assert.ok(priced.has('[Content_Types].xml'));assert.match(priced.get('xl/workbook.xml')!,/Current stock/);assert.match(sheet,/inlineStr.*=SUM\(A1\) &amp; &lt;Oil&gt; &quot;آئل&quot;/);assert.doesNotMatch(sheet,/<f>|\u0001/);assert.match(sheet,/<c r="B2" s="0"><v>77<\/v>/);assert.match(sheet,/<c r="C2" s="2"><v>240.73<\/v>/);assert.match(sheet,/<c r="C3" s="2"\/>/);assert.match(sheet,/state="frozen"/);assert.doesNotMatch(basic.get('xl/worksheets/sheet1.xml')!,/Cost per piece|240\.73|r="C/);
 const file=stockExcelFile(rows,true,'2026-12-04');assert.equal(file.type,STOCK_EXCEL_TYPE);assert.equal(file.name,'Current-stock-2026-12-04-with-cost.xlsx');
});
