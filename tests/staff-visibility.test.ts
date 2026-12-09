import {test} from 'node:test';import assert from 'node:assert/strict';
import {visibleLedgerEntries,visibleRetailers,inventoryForRole} from '../lib/staff-visibility';
import {staffCashSummary} from '../lib/staff-cash-summary';
import type {Retailer,Entry} from '../lib/ledger';import type {Expense} from '../lib/expenses';
test('staff activity fails closed for customers, vendors and unknown accounts, while preserving retailer histories',()=>{
 const directory=[{id:'retailer'},{id:'customer',accountType:'customer'},{id:'old-retailer',deletedAt:'yesterday'}] as Retailer[],entries=['retailer','customer','vendor','missing','old-retailer'].map((retailerId,i)=>({id:String(i),retailerId})) as Entry[];
 for(const role of ['salesman','zic-salesperson']){assert.deepEqual(visibleRetailers(directory,role).map(r=>r.id),['retailer','old-retailer']);assert.deepEqual(visibleLedgerEntries(entries,directory,role).map(e=>e.retailerId),['retailer','old-retailer']);assert.deepEqual(visibleLedgerEntries(entries,[],role),[]);}
 for(const role of ['admin','accountant'])assert.deepEqual(visibleLedgerEntries(entries,directory,role),entries);
});
test('ZIC filtering removes other brands from both products and catalog, including formerly broad cached inventories',()=>{
 const inventory={brands:[{id:'zic'},{id:'s-oil'}],products:[{brandId:'zic',name:'M3'},{brandId:'s-oil',name:'Other oil'}]},copy=structuredClone(inventory);assert.deepEqual(inventoryForRole(inventory,'zic-salesperson'),{brands:[{id:'zic'}],products:[{brandId:'zic',name:'M3'}]});assert.deepEqual(inventory,copy);for(const role of ['salesman','admin','accountant'])assert.deepEqual(inventoryForRole(inventory,role),inventory);
});
test('staff cash shows the remaining all-date wallet after partial/full handovers and pending expenses exactly once',()=>{
 const expenses=[{staffId:'hassan',account:'staff',status:'pending',amount:200,date:'2026-11-30'},{staffId:'hassan',account:'staff',status:'approved',amount:500},{staffId:'tajammul',account:'staff',status:'pending',amount:900}] as Expense[];
 const before=staffCashSummary({id:'hassan',balance:5000,pending:1000},expenses,'hassan');assert.deepEqual(before,{confirmed:5000,pendingCollections:1000,pendingExpenses:200,remaining:5800,pending:true});assert.equal(staffCashSummary({id:'hassan',balance:2000,pending:1000},expenses,'hassan').remaining,2800);assert.equal(staffCashSummary({id:'hassan',balance:0,pending:0},[],'hassan').remaining,0);assert.equal(staffCashSummary({id:'hassan',balance:-100,pending:0},[],'hassan').remaining,-100);
});
