import {test} from 'node:test';import assert from 'node:assert/strict';
import {retailerDSREntries,onlineDSRReceipts,settlementEntries,settlementTotals,entryStamp,expenseStamp,reportMatches} from '../lib/settlement';
import {receiptEffect} from '../lib/cash-accounts';import {staffReceiptEffect} from '../lib/staff-cash-effects';import {validateExpense,expenseEffect} from '../lib/expenses';
const row:any={id:'r',retailerId:'shop',type:'recovery',amount:10000,date:'2026-11-30',createdAt:'now',createdBy:'a',createdName:'Tajammul',status:'pending',paymentAccount:'cash',cashCustody:'staff'};
test('staff cash moves pending to held, never directly to company cash; legacy receipts retain their original route',()=>{assert.deepEqual(receiptEffect(row,'cash'),{balance:0,pending:0});assert.deepEqual(staffReceiptEffect(row,'a'),{balance:0,pending:10000});assert.deepEqual(staffReceiptEffect({...row,status:'approved'},'a'),{balance:10000,pending:0});assert.deepEqual(staffReceiptEffect({...row,status:'cancelled'},'a'),{balance:0,pending:0});assert.deepEqual(staffReceiptEffect(row,'other'),{balance:0,pending:0});assert.deepEqual(receiptEffect({...row,cashCustody:undefined},'cash'),{balance:0,pending:10000});});
test('a combined all-staff DSR keeps net sales, cash, online receipts and expenses distinct',()=>{const entries=[row,{...row,id:'s',type:'sale',amount:7500,discountPaisa:14,createdBy:'b'},{...row,id:'online',amount:2000,paymentAccount:'muhammad-easypaisa'},{...row,id:'cancelled',status:'cancelled',amount:99999}];assert.equal(settlementEntries(entries,'2026-11-30').length,4);assert.equal(settlementEntries(entries,'2026-11-30','a').length,3);const t=settlementTotals(entries,[{origin:'dsr',amount:500,status:'pending'} as any]);assert.equal(t.cash,10000);assert.equal(t.staffCash,10000);assert.equal(t.creditSales,7500);assert.equal(t.discounts,14);assert.equal(t.online['muhammad-easypaisa'],2000);assert.equal(t.expenses,500);});
test('new offline entries or corrections invalidate the current report snapshot without deleting its approval history',()=>{const approved={...row,status:'approved'},expense:any={origin:'dsr',id:'e',version:2,status:'approved'},handover:any={id:'h'},report:any={entryVersions:{r:entryStamp(approved)},expenseVersions:{e:expenseStamp(expense)},handoverIds:['h']};assert.equal(reportMatches(report,[approved],[expense],[handover]),true);assert.equal(reportMatches(report,[approved,{...row,id:'late'}],[expense],[handover]),false);assert.equal(reportMatches(report,[{...approved,amount:9000}],[expense],[handover]),false);assert.equal(reportMatches(report,[approved],[{...expense,version:3}],[handover]),false);});
test('expense payments only affect their selected source after approval and refund it on cancellation',()=>{const e:any={date:'2026-11-29',categoryId:'food',categoryName:'Food',amount:500,description:'Lunch',account:'staff',staffId:'a',staffVisible:true,status:'pending'};validateExpense(e);assert.equal(expenseEffect(e,'staff:a'),0);assert.equal(expenseEffect({...e,status:'approved'},'staff:a'),-500);assert.equal(expenseEffect({...e,status:'approved'},'cash'),0);assert.equal(expenseEffect({...e,status:'cancelled'},'staff:a'),0);assert.throws(()=>validateExpense({...e,account:'cash'}));});

test('DSR includes only known retailers, including merged sources, and excludes customer/vendor/orphan entries',()=>{const directory=new Map<string,any>([['shop',{id:'shop'}],['source',{id:'source',mergedInto:'shop'}],['customer',{id:'customer',accountType:'customer'}],['vendor',{id:'vendor',accountType:'vendor'}]]),entries=['shop','source','customer','vendor','missing'].flatMap(retailerId=>['sale','cash-sale','recovery'].map(type=>({...row,id:retailerId+'-'+type,retailerId,type,paymentAccount:'muhammad-easypaisa'})));const scoped=retailerDSREntries(entries,directory);assert.equal(scoped.length,6);assert.deepEqual(new Set(scoped.map(e=>e.retailerId)),new Set(['shop','source']));const totals=settlementTotals(scoped,[]);assert.equal(totals.creditSales,20000);assert.equal(totals.online['muhammad-easypaisa'],40000);});
test('online DSR details reconcile every active receipt to the selected account total',()=>{const entries=[{...row,id:'easy1',paymentAccount:'muhammad-easypaisa'},{...row,id:'easy2',type:'cash-sale'},{...row,id:'easy3',status:'approved'},{...row,id:'cancelled',status:'cancelled'},{...row,id:'credit',type:'sale'},{...row,id:'bank',paymentAccount:'albaraka-ct'}].map((e:any)=>['easy2','easy3','cancelled','credit'].includes(e.id)?{...e,paymentAccount:'muhammad-easypaisa'}:e);const details=onlineDSRReceipts(entries,'muhammad-easypaisa');assert.deepEqual(details.map(e=>e.id),['easy1','easy2','easy3']);assert.equal(details.reduce((n,e)=>n+e.amount,0),settlementTotals(entries,[]).online['muhammad-easypaisa']);assert.equal(onlineDSRReceipts(entries,'albaraka-ct').length,1);assert.deepEqual(onlineDSRReceipts(entries,'cash'),[]);});

test('DSR totals and approval matching ignore external and legacy expenses',()=>{const entries=[{...row,status:'approved'}],included:any={id:'inside',origin:'dsr',amount:500,status:'approved',version:1},outside:any={id:'outside',origin:'expenses',amount:99999,status:'pending',version:1},legacy:any={id:'legacy',amount:88888,status:'pending',version:1};const totals=settlementTotals(entries,[included,outside,legacy]);assert.equal(totals.expenses,500);assert.equal(totals.pending,0);const report:any={entryVersions:{r:entryStamp(entries[0])},expenseVersions:{inside:expenseStamp(included)},handoverIds:[]};assert.equal(reportMatches(report,entries,[included,outside,legacy],[]),true);assert.equal(reportMatches(report,entries,[{...included,version:2},outside],[]),false);});

import {dsrStaffCash} from '../lib/dsr-staff-cash';
import type {StaffTransfer} from '../lib/staff-transfers';
test('a split handover removes digital funds from DSR physical cash without changing collections',()=>{
 const date='2026-12-17';
 const recovery={id:'receipt',date,retailerId:'shop',type:'recovery',paymentAccount:'cash',cashCustody:'staff',createdBy:'h',status:'pending',amount:1500000} as import('../lib/ledger').Entry;
 const transfer={id:'split',date,status:'received',senderId:'h',recipientId:'t',recipientKind:'staff',amount:1500000,walletAmount:250000} as StaffTransfer;
 const [h,t]=dsrStaffCash(date,[recovery],[],[],[transfer]);
 assert.equal(h.collected,1500000);
 assert.equal(h.remaining,0);
 assert.equal(t.remaining,1250000);
 const [,deposited]=dsrStaffCash(date,[recovery],[],[],[{...transfer,walletDeposit:'muhammad-easypaisa'}]);
 assert.equal(deposited.remaining,1250000);
});

import {handoverDate,newestHandoverFirst} from '../lib/handover-order';
test('cash handovers use the business date first and the original time within each day',()=>{
 const rows=[
  {id:'old-date',date:'2026-12-16',time:'2026-12-17T20:00:00Z'},
  {id:'earlier',date:'2026-12-17',time:{seconds:1797500000,nanoseconds:100000}},
  {id:'latest',date:'2026-12-17',time:{seconds:1797500000,nanoseconds:900000}}
 ];
 assert.deepEqual(rows.sort(newestHandoverFirst).map(r=>r.id),['latest','earlier','old-date']);
 assert.equal(handoverDate('2026-12-16T20:00:00Z'),'2026-12-17');
});

import {previewIncomingHandovers} from '../lib/wallet-handover-preview';
test('the wallet previews an incoming split before acceptance without adding the test sender cash twice',()=>{
 const pending={id:'split',senderId:'hassan',recipientId:'tajammul',recipientKind:'staff',status:'pending',amount:100000,walletAmount:50000} as StaffTransfer;
 assert.deepEqual(previewIncomingHandovers([pending],'tajammul'),{cash:50000,wallet:50000,count:1});
 const sample={...pending,senderId:'owner',recipientId:'test-tajammul'};
 const preview=previewIncomingHandovers([sample],'owner','test-tajammul');
 assert.equal(200000+preview.cash,150000);
 assert.equal(preview.wallet,50000);
 assert.deepEqual(previewIncomingHandovers([{...sample,status:'received'}],'owner','test-tajammul'),{cash:0,wallet:0,count:0});
 assert.deepEqual(previewIncomingHandovers([{...pending,status:'cancelled'}],'tajammul'),{cash:0,wallet:0,count:0});
});
