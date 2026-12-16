import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseRequest,projections,requestId,type Approval} from '../lib/approval';
import {locationQuantities} from '../lib/stock-locations';
import {pendingStock} from '../lib/provisional-stock';
import {today} from '../lib/ledger';
const date=today();
function request(input:unknown):Approval{
 const body=JSON.stringify(input),data=parseRequest(body);
 return {body,data,uid:'imran',status:'pending',id:requestId(data)};
}
test('both sides of a transfer remain pending, including net zero movement, until a decision',()=>{
 const row=request({kind:'transfer',id:'one',date,from:'cash',to:'petty-cash',amount:600,note:''});
 const view=projections([row]);
 assert.equal(view.cash.get('cash'),-600);
 assert.equal(view.cash.get('petty-cash'),600);
 for(const status of ['cancelled','approved'] as const)assert.equal(projections([{...row,status}]).cash.size,0);
 assert.throws(()=>request({...row.data,to:'cash'}));
});
test('purchase, office transfer and sale project the right quantity and never trust client totals',()=>{
 const item={productId:'p',name:'Oil',stockLocation:'office',piecesPerCarton:12,quantityPieces:4,priceBasis:'piece',pricePaisa:500,amount:1,volumeMl:1000};
 const purchase=request({kind:'purchase',vendorId:'v',payment:'credit',account:'cash',amount:0,date,id:'purchase',items:[item],note:''});
 const move=request({kind:'move',id:'move',productId:'p',delta:1,version:2,date});
 const sale=request({kind:'ledger',rows:[{id:'sale',retailerId:'r',date,dueDate:'',note:'',createdAt:new Date().toISOString(),type:'sale',items:[{...item,quantityPieces:2}],amount:1000,status:'approved',tradeOperationId:'forged'}]});
 const view=projections([purchase,move,sale]);
 assert.equal(view.vendors.get('v'),2000);
 assert.equal(view.entries[0].status,'pending');
 assert.equal(view.entries[0].tradeOperationId,undefined);
 assert.deepEqual(locationQuantities({id:'p',quantityPieces:10,officePieces:2},pendingStock(view.entries,view.stock)),{total:12,office:5,warehouse:7});
});
