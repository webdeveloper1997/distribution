import {test} from 'node:test';
import assert from 'node:assert/strict';
import {locationQuantities,officeAfter,stockLocation,validateOfficePieces} from '../lib/stock-locations';
import {inventoryView,inventoryFields,validateInventory,type InventoryProduct} from '../lib/inventory';
import {pendingStock} from '../lib/provisional-stock';
import {makeTradeLine} from '../lib/stock-trade';
import {stockExportRows,stockExcelFile} from '../lib/inventory-export';
import type {Entry} from '../lib/ledger';
const product:InventoryProduct={id:'p',name:'Oil',brandId:'brand',categoryId:'',kind:'fluid',volumeMl:1000,piecesPerCarton:12,quantityPieces:24,officePieces:8,costPaisa:100,costBasis:'piece',inventoryVerified:false,reviewNote:'',version:1,source:null,lastMovementId:'first',updatedBy:'admin',createdBy:'admin'};
const line=makeTradeLine({productId:'p',name:'Oil',piecesPerCarton:12,volumeMl:1000,quantityPieces:3,priceBasis:'piece',pricePaisa:200,stockLocation:'office'});
const entry={id:'sale',retailerId:'r',type:'sale',status:'pending',date:'2026-12-11',createdAt:'2026-12-11T10:00:00Z',amount:600,items:[line]} as Entry;
test('legacy stock stays in Warehouse, and published stock retains locations without private costs',()=>{
 const {officePieces:_,...legacy}=product;
 assert.deepEqual(locationQuantities(legacy),{total:24,office:0,warehouse:24});
 assert.equal(stockLocation(undefined),'warehouse');assert.throws(()=>stockLocation('invalid'));
 assert.equal(inventoryView(product).officePieces,8);assert.equal('costPaisa' in inventoryView(product),false);
 assert.equal(inventoryFields(product).officePieces,8);
 assert.equal(validateInventory(product).officePieces,8);
 assert.throws(()=>validateInventory({...product,officePieces:25}));
});
test('transfers and sales enforce location capacity while conserving the total',()=>{
 assert.equal(officeAfter(product,24,6),14);
 assert.equal(officeAfter(product,24,-8),0);
 assert.equal(officeAfter(product,21,-3),5);
 assert.equal(officeAfter(product,21,0),8);
 for(const [total,delta] of [[24,-9],[24,17],[7,0],[21,-9]])assert.throws(()=>officeAfter(product,total,delta),/Insufficient/);
 for(const n of [-1,1.2,25,NaN])assert.throws(()=>validateOfficePieces(24,n));
});
test('pending Office sales and Warehouse returns project separately and cancellation releases reservations',()=>{
 const returned={...entry,id:'return',type:'sale-return',returnInfo:{productId:'p',quantityPieces:2,condition:'resellable',stockLocation:'warehouse'}} as Entry;
 const pending=pendingStock([entry,returned]);
 assert.deepEqual(locationQuantities(product,pending),{total:23,office:5,warehouse:18});
 assert.deepEqual(locationQuantities(product,pendingStock([{...entry,status:'cancelled'}])),{total:24,office:8,warehouse:16});
 const approved={...product,quantityPieces:21,officePieces:5};
 assert.deepEqual(locationQuantities(approved),locationQuantities(product,pendingStock([entry])));
 assert.equal(makeTradeLine(line).stockLocation,'office');
 assert.throws(()=>makeTradeLine({...line,stockLocation:'bad' as any}));
});
test('each stock Excel uses the chosen projected quantity with the original per-piece cost',()=>{
 const pending=pendingStock([entry]),brands=[{id:'brand',name:'Brand',categoryId:''}];
 for(const [scope,pieces] of [['total',21],['office',5],['warehouse',16]] as const){
  const rows=stockExportRows([product],brands,'admin',pending,true,scope);
  assert.equal(rows[0].pieces,pieces);assert.equal(rows[0].costPaisa,100);
  const file=stockExcelFile(rows,true,'2026-12-11',scope);assert.match(file.name,scope==='total'?/Current-stock/:scope==='office'?/Office-stock/:/Warehouse-stock/);
 }
 assert.equal(stockExportRows([product],brands,'salesman',pending,true,'office')[0].costPaisa,null);
 assert.equal(stockExportRows([{...product,officePieces:0}],brands,'admin',new Map(),false,'office').length,0);
});
