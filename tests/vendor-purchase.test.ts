import {test} from 'node:test';
import assert from 'node:assert/strict';
import {vendorPurchaseEffect} from '../lib/vendor-purchase';
import {vendorInvoiceModel} from '../lib/vendor-invoice';
import {readPriceDraft,savePurchaseDraft,type PriceDraft} from '../lib/purchase-draft';
test('purchase invoice presentation preserves credit, cash and advance balances with vendor labels',()=>{
 for(const [before,payment] of [[1200000,'credit'],[-5000000,'advance'],[-1000000,'cash']] as const){
  const effect=vendorPurchaseEffect(before,3600000,payment),row={kind:'purchase' as const,number:'PUR-123',date:'2026-12-22',amount:3600000,items:[],payment,account:'cash',note:'Supplier reference',balanceAfter:effect.balanceAfter,advanceAppliedPaisa:effect.advanceAppliedPaisa},copy=structuredClone(row),model=vendorInvoiceModel(row,'Alghani');
  assert.equal(model.entry.amount,row.amount);assert.equal(model.entry.balanceAfter,effect.balanceAfter);assert.equal(model.presentation.previousBalance,Math.abs(before));assert.equal(model.presentation.title,'PURCHASE INVOICE');assert.equal(model.presentation.balanceLabel,effect.balanceAfter<0?'ADVANCE REMAINING':'REMAINING PAYABLE');assert.deepEqual(row,copy);
 }
});
test('price drafts preserve the exact selected basis and raw inputs, and fail closed on invalid storage',()=>{
 const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),store=new Map<string,string>();Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(key:string)=>store.get(key)??null,setItem:(key:string,value:string)=>store.set(key,value)}});
 try{for(const basis of ['piece','carton','total'] as const){const draft:PriceDraft={open:true,step:'price',selected:null,editing:null,cartons:'2',pieces:'3',price:'12000.5000',basis,location:'office'};assert.equal(savePurchaseDraft('one',draft),true);assert.deepEqual(readPriceDraft('one'),draft);assert.equal(readPriceDraft('another-account'),null);}store.set('one','{"basis":"invalid"}');assert.equal(readPriceDraft('one'),null);store.set('one','invalid-json');assert.equal(readPriceDraft('one'),null);}finally{if(previous)Object.defineProperty(globalThis,'localStorage',previous);else delete (globalThis as any).localStorage;}
});
test('advance pays stock without a second cash deduction, including partial and exact settlement',()=>{assert.deepEqual(vendorPurchaseEffect(-100000,30000,'advance'),{balanceAfter:-70000,cashPaidPaisa:0,advanceAppliedPaisa:30000});assert.deepEqual(vendorPurchaseEffect(-100000,100000,'advance'),{balanceAfter:0,cashPaidPaisa:0,advanceAppliedPaisa:100000});assert.deepEqual(vendorPurchaseEffect(-100000,130000,'advance'),{balanceAfter:30000,cashPaidPaisa:0,advanceAppliedPaisa:100000});});
test('credit applies existing advance while Pay now preserves it and uses fresh funds',()=>{assert.deepEqual(vendorPurchaseEffect(-100000,30000,'credit'),{balanceAfter:-70000,cashPaidPaisa:0,advanceAppliedPaisa:30000});assert.deepEqual(vendorPurchaseEffect(-100000,30000,'cash'),{balanceAfter:-100000,cashPaidPaisa:30000,advanceAppliedPaisa:0});assert.deepEqual(vendorPurchaseEffect(100000,30000,'credit'),{balanceAfter:130000,cashPaidPaisa:0,advanceAppliedPaisa:0});});
test('advance mode rejects missing advance and invalid financial inputs',()=>{for(const balance of [0,100])assert.throws(()=>vendorPurchaseEffect(balance,100,'advance'),/no advance/);for(const amount of [0,-1,1.1,10000000001])assert.throws(()=>vendorPurchaseEffect(-100,amount,'advance'));assert.throws(()=>vendorPurchaseEffect(-100,10,'invalid' as any));});
