import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeCustomer,isCustomer,WALK_IN_CUSTOMER} from '../lib/customers';
import {ledger,type Entry} from '../lib/ledger';
import {retailerTotals} from '../lib/retailer-directory';
import {makeMergedRetailer} from '../lib/retailer-merge';
import {receiptText} from '../app/transaction-receipt';
test('optional customer name and phone default to independent zero-opening walk-in accounts',()=>{
 const a=makeCustomer({name:' ',phone:''},'walk-in-a'),b=makeCustomer({name:'',phone:''},'walk-in-b');assert.equal(a.name,WALK_IN_CUSTOMER);assert.equal(isCustomer(a),true);assert.deepEqual(a.contacts,[]);assert.deepEqual(a.opening,[0,0,0,0]);assert.equal(a.asOf,'2026-11-28');assert.notEqual(a.id,b.id);
 const named=makeCustomer({name:' Anwar ',phone:' 03001234567 '},'named');assert.equal(named.name,'Anwar');assert.equal(named.phone,'03001234567');assert.equal(makeCustomer({name:'',phone:'03001234567'},'phone').name,WALK_IN_CUSTOMER);assert.throws(()=>makeCustomer({name:'x'.repeat(201),phone:''},'long'));assert.throws(()=>makeCustomer({name:'',phone:'1'.repeat(41)},'long'));
});
test('customer credit, cash sales and recoveries keep separate complete balances and retailer totals',()=>{
 const customer=makeCustomer({name:'Customer',phone:''},'customer'),retailer={...customer,id:'retailer',accountType:undefined,name:'Retailer',opening:[10000,0,0,0]};const base={retailerId:customer.id,date:'2026-11-28',createdAt:'now',note:'',dueDate:'',status:'approved' as const};const entries:Entry[]=[{...base,id:'credit',type:'sale',amount:75000},{...base,id:'cash',type:'cash-sale',amount:50000},{...base,id:'recovery',type:'recovery',amount:20000},{...base,id:'cancelled',type:'sale',amount:99900,status:'cancelled'}];const balance=ledger(customer,entries,'2026-11-30');assert.equal(balance.balance,55000);assert.equal(ledger(retailer,entries,'2026-11-30').balance,10000);
 const totals=retailerTotals([customer,retailer],new Map([[customer.id,balance],[retailer.id,ledger(retailer,entries,'2026-11-30')]]));assert.equal(totals.activeBalance,10000);assert.equal(totals.activeCount,1);
 assert.throws(()=>makeMergedRetailer('Mixed',[customer,retailer],'merged',retailer.id,'2026-11-30'),/Customers cannot/);
});
test('customer invoice names identify the customer and preserve the sale balance',()=>{
 const customer=makeCustomer({name:'',phone:''},'customer');const entry:Entry={id:'sale',retailerId:customer.id,type:'sale',amount:10000,date:'2026-11-28',createdAt:'now',note:'',dueDate:'',createdName:'Imran',customerBalanceBefore:0,customerBalanceAfter:10000};const text=receiptText(entry,customer,10000);assert.match(text,/Customer: Walk-in Customer/);assert.match(text,/Recorded by: Imran/);assert.match(text,/Balance after entry: Rs 100/);assert.doesNotMatch(text,/Retailer:/);
});

test('customer opening receivables affect debt but never count as a sale',async()=>{const {customerOpeningAmount,canSetCustomerOpening}=await import('../lib/customer-opening');const c=makeCustomer({name:'Opening customer',phone:'',openingAmount:'174470',openingDate:'2026-11-28'},'opening-customer');assert.deepEqual(c.opening,[17447000,0,0,0]);const recovery:Entry={id:'payment',retailerId:c.id,type:'recovery',amount:10000000,date:'2026-12-03',createdAt:'now',note:'',dueDate:'',status:'approved'};assert.equal(ledger(c,[],recovery.date).balance,17447000);assert.equal(ledger(c,[recovery],recovery.date).balance,7447000);assert.equal(canSetCustomerOpening(c),false);assert.equal(canSetCustomerOpening(makeCustomer({name:'',phone:''},'empty')),true);assert.equal(customerOpeningAmount(''),0);for(const amount of ['-1','1e3','0.001','100000001'])assert.throws(()=>customerOpeningAmount(amount));for(const date of ['2026-11-27','2026-11-31','2099-01-01'])assert.throws(()=>makeCustomer({name:'',phone:'',openingAmount:'1',openingDate:date},'bad'));});
