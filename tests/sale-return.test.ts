import {test} from 'node:test';
import assert from 'node:assert/strict';
import {originalReturnCredit,returnAllocation,returnProductId,validateReturn} from '../lib/sale-return';
import {ledger,confirmedLedger,type Entry,type Retailer} from '../lib/ledger';
import {makeTradeLine} from '../lib/stock-trade';
import {pendingStock,projectStock} from '../lib/provisional-stock';
const sale:Entry={id:'sale',retailerId:'r',type:'sale',amount:999,discountPaisa:1,items:[makeTradeLine({productId:'p',name:'Oil',piecesPerCarton:12,volumeMl:1000,quantityPieces:3,priceBasis:'carton',pricePaisa:4000})],status:'approved',date:'2026-12-04',createdAt:'2026-12-04T01:00:00Z',note:'',dueDate:''};
const info={productId:'p',productName:'Oil',brandId:'zic',quantityPieces:1,sourceSaleId:'sale',settlement:'credit' as const,refundAccount:'' as const,condition:'resellable' as const};
const returned:Entry={...sale,id:'return',type:'sale-return',items:undefined,amount:333,discountPaisa:undefined,status:'pending',returnInfo:info};
test('partial original-price returns conserve discounted credit and FIFO cost down to last paisa',()=>{
 let pieces=0,creditPaisa=0;for(let i=0;i<3;i++){const credit=originalReturnCredit(sale,'p',1,{pieces,creditPaisa,allocations:[]});pieces++;creditPaisa+=credit;}assert.equal(creditPaisa,999);assert.throws(()=>originalReturnCredit(sale,'p',1,{pieces,creditPaisa,allocations:[]}),/exceeds/);
 const lots=[{id:'old',date:'2026-11-28',pieces:3,costPaisa:1001,productId:'p'}];let allocations:typeof lots=[];for(let i=0;i<3;i++)allocations.push(...returnAllocation(lots,allocations,'p',1).allocations);assert.equal(allocations.reduce((n,a)=>n+a.costPaisa,0),1001);
});
test('large valid invoices allocate credit without unsafe integer multiplication',()=>{const big={...sale,amount:9999999999,items:[makeTradeLine({...sale.items![0],quantityPieces:1000000,priceBasis:'piece',pricePaisa:10000})]};assert.equal(originalReturnCredit(big,'p',1000000),9999999999);});
test('pending return reduces displayed debt, approval confirms it, cancellation excludes it; refunds do not change debt',()=>{
 const r:Retailer={id:'r',name:'Fixture',area:'',phone:'',location:'',opening:[1000,0,0,0],asOf:'2026-12-04'};
 assert.equal(ledger(r,[returned]).balance,667);assert.equal(confirmedLedger(r,[returned]).balance,1000);assert.equal(ledger(r,[{...returned,status:'cancelled'}]).balance,1000);assert.equal(confirmedLedger(r,[{...returned,status:'approved'}]).balance,667);assert.equal(ledger(r,[{...returned,returnInfo:{...info,settlement:'refund',refundAccount:'cash'}}]).balance,1000);
});
test('stock projections add resellable returns, exclude damaged items, and never invent provisional costs',()=>{
 const product:any={id:'p',quantityPieces:10,costPaisa:1000,costBasis:'piece'};const state=projectStock(product,pendingStock([returned]));assert.equal(state.quantityPieces,11);assert.equal(state.pending,true);assert.equal(state.valuePaisa,null);assert.equal(state.costUnavailable,true);assert.equal(projectStock(product,pendingStock([{...returned,returnInfo:{...info,condition:'damaged'}}])).quantityPieces,10);
});
test('unknown and malformed return values are rejected, new product references normalize names',()=>{
 assert.throws(()=>validateReturn({...info,quantityPieces:1.5},333),/whole/);assert.throws(()=>validateReturn({...info,settlement:'refund',refundAccount:''},333),/settle/);assert.throws(()=>validateReturn(info,0),/credit/);assert.equal(returnProductId(' Oil  1L ','zic'),returnProductId('oil 1l','zic'));assert.notEqual(returnProductId('oil 1l','zic'),returnProductId('oil 1l','shell'));
});
import {entryContent,entryStamp} from '../lib/settlement';
import {makeDailyReport} from '../lib/settlement-report';
import {receiptBalance} from '../lib/receipt-image';
import {transactionDocument} from '../lib/printing/receipt-builder';
import {DEFAULT_PRINTER} from '../lib/printing/config';
test('existing DSR change stamps retain their original serialization',()=>{
 assert.equal(entryContent(sale),JSON.stringify([sale.id,sale.retailerId,sale.type,sale.amount,sale.date,sale.createdBy,sale.createdName,sale.createdAt,sale.updatedAt,sale.paymentAccount,sale.cashCustody,sale.discountPaisa,sale.items,sale.note,sale.previousNote,sale.baseNotes]));
});
test('DSR includes retailer returns, preserves balances and subtracts refunds from account movement',()=>{
 const r:Retailer={id:'r',name:'Fixture',area:'',phone:'',location:'',opening:[1000,0,0,0],asOf:'2026-12-04'},e:Entry={...returned,status:'approved',returnInfo:{...info,settlement:'refund',refundAccount:'albaraka-ct'}};
 const report=makeDailyReport({date:'2026-12-04',entryVersions:{[e.id]:entryStamp(e)},expenseVersions:{},handoverIds:[],approvedBy:'a',approvedName:'Admin',approvedAt:'',version:1},[e],new Map([['r',r]]),[],[],[]);assert.equal(report.totals.returns,333);assert.equal(report.accounts[0].balance,1000);assert.equal(report.channels[0].refunds,333);assert.equal(report.channels[0].net,-333);assert.match(report.accounts[0].records[0].goods[0],/pieces returned/);
});
test('return receipts show return value and stock quantity with the correct resulting balance',()=>{
 const e={...returned,customerBalanceBefore:1000,number:'RTN-fixture'},r:Retailer={id:'r',name:'Fixture',area:'',phone:'',location:'',opening:[1000,0,0,0],asOf:'2026-12-04'};assert.equal(receiptBalance(e,1000),667);const receipt=transactionDocument(e,r,DEFAULT_PRINTER,{});assert.equal(receipt.title,'SALE RETURN RECEIPT');const text=receipt.lines.map(l=>l.text).join('\n');assert.match(text,/Oil - 1 pieces/);assert.match(text,/RETURN VALUE/);assert.match(text,/Account credit/);assert.doesNotMatch(text,/CREDIT SALE INVOICE|Earlier sale/);
});
