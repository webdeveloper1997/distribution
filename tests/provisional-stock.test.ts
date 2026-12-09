import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pendingStock,projectStock} from '../lib/provisional-stock';
import {ledger,confirmedLedger,today,type Retailer,type Entry} from '../lib/ledger';
import {makeTradeLine} from '../lib/stock-trade';
import {inventoryView,type InventoryProduct} from '../lib/inventory';
const product:InventoryProduct={id:'oil',name:'Oil',brandId:'brand',categoryId:'',kind:'fluid',volumeMl:1000,piecesPerCarton:12,quantityPieces:10,costPaisa:50000,costBasis:'piece',inventoryVerified:true,reviewNote:'',source:null,version:1,lastMovementId:'opening',createdBy:'admin',updatedBy:'admin'};
const retailer:Retailer={id:'shop',name:'Shop',area:'',phone:'',location:'',asOf:today(),opening:[10000,0,0,0]};
const sale:Entry={id:'invoice',retailerId:'shop',type:'sale',amount:75000,items:[makeTradeLine({productId:'oil',name:'Oil',volumeMl:1000,piecesPerCarton:12,quantityPieces:1,priceBasis:'piece',pricePaisa:75000})],date:today(),createdAt:'2026-11-29T01:00:00Z',note:'',dueDate:'',status:'pending'};
test('10 pieces minus a pending sale displays 9; approval keeps 9; rejection restores 10',()=>{
 const provisional=projectStock(product,pendingStock([sale]));assert.equal(provisional.quantityPieces,9);assert.equal(provisional.pending,true);assert.equal(provisional.valuePaisa,450000);assert.equal(product.quantityPieces,10);
 const approved=projectStock({...product,quantityPieces:9},pendingStock([{...sale,status:'approved'}]));assert.equal(approved.quantityPieces,9);assert.equal(approved.pending,false);
 const cancelled=projectStock(product,pendingStock([{...sale,status:'cancelled'}]));assert.equal(cancelled.quantityPieces,10);assert.equal(cancelled.pending,false);
});
test('pending stock corrections replace the old quantity, duplicate IDs count once, and cash sales reserve stock',()=>{
 const changed={...sale,type:'cash-sale' as const,items:[makeTradeLine({...sale.items![0],quantityPieces:3})]};
 assert.equal(projectStock(product,pendingStock([sale,changed])).quantityPieces,7);
 assert.equal(projectStock(inventoryView(product),pendingStock([changed])).quantityPieces,7);
 assert.equal(projectStock(inventoryView(product),pendingStock([changed])).valuePaisa,null);
 const oversold=projectStock(product,pendingStock([{...sale,items:[makeTradeLine({...sale.items![0],quantityPieces:11})]}]));assert.equal(oversold.quantityPieces,-1);assert.equal(oversold.costUnavailable,true);
});
test('pending recovery changes the displayed balance immediately while confirmed posting snapshots stay separate',()=>{
 const recovery={...sale,type:'recovery' as const,amount:2000,items:undefined};assert.equal(ledger(retailer,[recovery]).balance,8000);assert.equal(confirmedLedger(retailer,[recovery]).balance,10000);assert.equal(ledger(retailer,[{...recovery,status:'approved'}]).balance,8000);assert.equal(ledger(retailer,[{...recovery,status:'cancelled'}]).balance,10000);
 assert.equal(ledger(retailer,[sale]).balance,85000);assert.equal(ledger(retailer,[{...sale,type:'cash-sale'}]).balance,10000);
});
