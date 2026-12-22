import {test} from 'node:test';
import assert from 'node:assert/strict';
import {splitAmounts,splitRecoveryId,splitRecoveryPair,validateSplitRecovery} from '../lib/recovery-split';
import {ledger,type Entry,type Retailer} from '../lib/ledger';
import {receiptBalance} from '../lib/receipt-image';
import {transactionDocument} from '../lib/printing/receipt-builder';
import {DEFAULT_PRINTER} from '../lib/printing/config';
import {settlementTotals,onlineDSRReceipts} from '../lib/settlement';
import {visitPair,visitRecoveryId,validateVisit} from '../lib/retailer-visit';
test('new EasyPaisa account accepts the online portion of a mixed recovery',()=>{
 assert.deepEqual(splitAmounts(500000,{enabled:true,cashAmount:'2000',onlineAccount:'col-abdul-waheed-easypaisa'}),{cash:200000,online:300000,account:'col-abdul-waheed-easypaisa'});
});
const cash:Entry={id:'cash',type:'recovery',amount:200000,retailerId:'r',date:'2026-12-04',createdAt:'2026-12-04T01:00:00Z',createdBy:'staff',createdName:'Recorder',createdRole:'salesman',status:'pending',paymentAccount:'cash',cashCustody:'staff',customerBalanceBefore:1000000,customerBalanceAfter:800000,note:'',dueDate:'',number:'REC-001000'},online:Entry={...cash,id:splitRecoveryId(cash.id),amount:300000,paymentAccount:'albaraka-ct',customerBalanceBefore:800000,customerBalanceAfter:500000,number:'REC-001001'};
const retailer:Retailer={id:'r',name:'Fixture',area:'',phone:'',location:'',opening:[1000000,0,0,0],asOf:'2026-12-04'};
test('cash plus online conserves total paisa and rejects missing, zero or excessive portions',()=>{
 assert.deepEqual(splitAmounts(500001,{enabled:true,cashAmount:'2000.01',onlineAccount:'albaraka-ct'}),{cash:200001,online:300000,account:'albaraka-ct'});for(const amount of ['0','-1','5000','6000','12.345'])assert.throws(()=>splitAmounts(500000,{enabled:true,cashAmount:amount,onlineAccount:'albaraka-ct'}));assert.throws(()=>splitAmounts(500000,{enabled:true,cashAmount:'2000',onlineAccount:'albaraka-2'}));
});
test('two ordinary recoveries reduce debt once by their sum, preserve cash custody and online DSR verification',()=>{
 validateSplitRecovery(cash,online);assert.equal(ledger(retailer,[cash,online]).balance,500000);assert.equal(receiptBalance(cash,999999,undefined,online),500000);const totals=settlementTotals([cash,online],[]);assert.equal(totals.recoveries,500000);assert.equal(totals.staffCash,200000);assert.equal(totals.online['albaraka-ct'],300000);assert.deepEqual(onlineDSRReceipts([cash,online],'albaraka-ct').map(e=>e.id),[online.id]);
});
test('receipt grouping rejects cancelled, unrelated or differently dated components',()=>{
 assert.equal(splitRecoveryPair(online,[cash,online])?.cash.id,cash.id);for(const changed of [{status:'cancelled'},{retailerId:'other'},{createdBy:'other'},{createdAt:'different'},{date:'2026-12-03'}])assert.equal(splitRecoveryPair(cash,[cash,{...online,...changed} as Entry]),null);
});
test('one thermal receipt shows total received and both payment amounts with final balance',()=>{
 const receipt=transactionDocument(cash,retailer,DEFAULT_PRINTER,{onlineRecovery:online}),text=receipt.lines.map(l=>l.text).join('\n');assert.match(text,/5,000/);assert.match(text,/2,000/);assert.match(text,/3,000/);assert.match(text,/Albaraka/);assert.match(text,/BALANCE DUE/);assert.equal(receipt.title,'PAYMENT RECEIPT');
});
test('sale plus mixed recovery is identified from any of its three entries and produces the correct closing balance',()=>{
 const sale:Entry={...cash,id:'sale',type:'sale',amount:100000,customerBalanceBefore:500000,customerBalanceAfter:600000,items:[{productId:'p',name:'Oil',piecesPerCarton:12,volumeMl:1000,quantityPieces:1,priceBasis:'piece',pricePaisa:100000,amount:100000}]},a={...cash,id:visitRecoveryId(sale.id)},b={...online,id:splitRecoveryId(visitRecoveryId(sale.id))};validateVisit(sale,a,b);for(const e of [sale,a,b])assert.equal(visitPair(e,[sale,a,b])?.sale.id,sale.id);assert.equal(receiptBalance(sale,0,a,b),600000);const receipt=transactionDocument(sale,retailer,DEFAULT_PRINTER,{recovery:a,onlineRecovery:b});assert.equal(receipt.title,'SALE + RECOVERY');assert.match(receipt.lines.map(l=>l.text).join('\n'),/6,000/);
});
import {recoveryReceiptEntry} from '../lib/recovery-split';
test('cancelling the cash portion removes it from a reissued online-only receipt balance',()=>{const cancelled={...cash,status:'cancelled' as const},preview=recoveryReceiptEntry(online,[cancelled,online]);assert.equal(online.customerBalanceBefore,800000);assert.equal(receiptBalance(preview,0),700000);});
import {saveTransactionDraft,readTransactionDraft} from '../lib/transaction-draft';
test('mixed recovery drafts retain both portions and remain scoped to the signed-in account',()=>{
 const old=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),values=new Map<string,string>();Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>values.set(key,value)}});
 try{const splitRecovery={enabled:true,cashAmount:'2000',onlineAccount:'albaraka-ct' as const};saveTransactionDraft('staff-a','r','recovery',{id:'draft',amount:'5000',date:'2026-12-04',paymentAccount:'cash',items:[],splitRecovery});assert.deepEqual(readTransactionDraft('staff-a','r','recovery')?.splitRecovery,splitRecovery);assert.equal(readTransactionDraft('staff-b','r','recovery'),null);}finally{if(old)Object.defineProperty(globalThis,'localStorage',old);else delete (globalThis as any).localStorage;}
});
test('a cancelled cash portion does not distort the combined sale and surviving online receipt',()=>{
 const sale:Entry={...cash,id:'sale',type:'sale',amount:100000,customerBalanceBefore:500000},a={...cash,id:visitRecoveryId(sale.id),status:'cancelled' as const},b={...online,id:splitRecoveryId(visitRecoveryId(sale.id))},preview=recoveryReceiptEntry(b,[sale,a,b]),pair=visitPair(sale,[sale,a,preview]);assert.equal(pair?.recovery.id,b.id);assert.equal(receiptBalance(sale,0,pair!.recovery),800000);
});
