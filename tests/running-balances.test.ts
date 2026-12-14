import {test} from 'node:test';
import assert from 'node:assert/strict';
import {retailerRunningBalances} from '../lib/retailer-running-balance';
import {ledger,type Entry,type Retailer} from '../lib/ledger';
import {cashHistoryEvents,cashRunningBalances} from '../lib/cash-history';
import type {CashMovement} from '../lib/cash-accounts';
const account:Retailer={id:'r',name:'Retailer',area:'',phone:'',location:'',asOf:'2026-11-28',opening:[10000,0,0,0]};
const directory=new Map([[account.id,account]]);
function entry(id:string,type:Entry['type'],amount:number,extra:Partial<Entry>={}):Entry{return {id,retailerId:'r',type,amount,date:'2026-12-01',createdAt:'2026-12-01T10:00:'+id.padStart(2,'0')+'Z',note:'',dueDate:'',status:'approved',...extra};}
test('running retailer balances include every earlier entry, pending effects and returns while ignoring stale receipt snapshots',()=>{
 const rows=[entry('01','sale',4000,{status:'pending'}),entry('02','recovery',1500,{customerBalanceAfter:999999}),entry('03','cash-sale',2000),entry('04','adjustment',-200),entry('05','sale-return',500,{returnInfo:{settlement:'credit'} as any}),entry('06','sale-return',800,{returnInfo:{settlement:'refund'} as any}),entry('07','sale',900,{status:'cancelled'})];
 const before=JSON.stringify(rows),balances=retailerRunningBalances(account,rows.slice().reverse(),directory);
 assert.deepEqual(rows.map(e=>balances.get(e.id)?.balance),[14000,12500,12500,12300,11800,11800,11800]);
 assert.ok(rows.every(e=>balances.get(e.id)?.pending));
 assert.equal(balances.get('07')?.balance,ledger(account,rows,'2026-12-01').balance);
 // Loading older UI rows does not change a newer row's already-complete balance.
 assert.equal(rows.slice(-1).map(e=>balances.get(e.id)?.balance)[0],11800);
 const cancelled=retailerRunningBalances(account,rows.map(e=>e.id==='01'?{...e,status:'cancelled'}:e),directory);
 assert.equal(cancelled.get('02')?.balance,8500);assert.equal(cancelled.get('07')?.pending,false);
 assert.equal(JSON.stringify(rows),before);
});
test('merged accounts count source openings once, respect their dates, and include late source entries',()=>{
 const second={...account,id:'s',asOf:'2026-11-29',opening:[5000,0,0,0]},merged={...account,id:'m',asOf:'2026-12-01',opening:[0,0,0,0],mergeSourceIds:['r','s']};
 const dir=new Map([account,second,merged].map(r=>[r.id,r]));
 const early=entry('01','sale',2000,{date:'2026-11-28'}),late=entry('02','recovery',1000,{retailerId:'s',date:'2026-12-02'});
 const rows=[early,late,early],result=retailerRunningBalances(merged,rows,dir);
 assert.equal(result.get('01')?.balance,12000);assert.equal(result.get('02')?.balance,16000);
 assert.equal(result.get('02')?.balance,ledger(merged,[early,late],'2026-12-02',dir).balance);
});
test('same-time entries have a stable ID order and advances retain signed balances',()=>{
 const a=entry('a','sale',1000,{createdAt:'same'}),b=entry('b','recovery',12000,{createdAt:'same'});
 const result=retailerRunningBalances(account,[b,a],directory);
 assert.equal(result.get('a')?.balance,11000);assert.equal(result.get('b')?.balance,-1000);
});
const stamp=(n:number)=>'2026-12-01T10:00:'+String(n).padStart(2,'0')+'Z';
function move(id:string,n:number,kind:CashMovement['kind'],amount:number,extra:Partial<CashMovement>={}):CashMovement{return {id,kind,amount,account:'albaraka-ct',date:'2026-12-01',note:'',createdBy:'admin',createdAt:stamp(n),...extra};}
test('bank running balances walk back from the full account total and stay stable across movement pages',()=>{
 const opening=move('opening',0,'opening',10000),withdrawal=move('withdrawal',2,'withdrawal',2000),transfer=move('transfer',4,'transfer',1000,{account:undefined,from:'albaraka-ct',to:'cash'}),refund=move('refund',5,'expense',300,{direction:'in'});
 const paid=entry('receipt','recovery',5000,{createdAt:stamp(1),paymentAccount:'albaraka-ct'}),pending=entry('pending','recovery',700,{createdAt:stamp(3),paymentAccount:'albaraka-ct',status:'pending'});
 const current={balance:12300,pending:700},movements=[opening,withdrawal,transfer,refund],receipts=[paid,pending];
 const all=cashHistoryEvents('albaraka-ct',movements,receipts,false),full=cashRunningBalances('albaraka-ct',all,current);
 assert.deepEqual(all.map(e=>full.get(e.key)?.balance),[13000,12700,13700,13000,15000,10000]);
 assert.deepEqual(all.map(e=>full.get(e.key)?.pending),[true,true,true,false,false,false]);
 const first=cashHistoryEvents('albaraka-ct',[refund,transfer],receipts,true),partial=cashRunningBalances('albaraka-ct',first,current);
 for(const e of first)assert.deepEqual(partial.get(e.key),full.get(e.key));
});
test('bank histories exclude staff-held cash, cancelled receipts have zero effect, and posting order handles backdated entries',()=>{
 const cancelled=entry('cancelled','recovery',900,{createdAt:stamp(3),status:'cancelled',paymentAccount:'cash'});
 const staff=entry('staff','recovery',500,{createdAt:stamp(4),paymentAccount:'cash',cashCustody:'staff',createdBy:'staff'});
 const deposit=move('deposit',2,'deposit',1000,{account:'cash',date:'2026-11-29'}),expense=move('expense',1,'finance',300,{account:'cash',direction:'out'});
 const events=cashHistoryEvents('cash',[deposit,expense],[cancelled,staff],false),balances=cashRunningBalances('cash',events,{balance:700,pending:0});
 assert.deepEqual(events.map(e=>e.key),['receipt:cancelled','movement:deposit','movement:expense']);
 assert.deepEqual(events.map(e=>balances.get(e.key)?.balance),[700,700,-300]);
});
