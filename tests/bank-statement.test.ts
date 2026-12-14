import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bankStatement} from '../lib/bank-statement';
import {statementBalanceType} from '../lib/account-statement';
import {statementExcel} from '../lib/statement-export';
import type {Entry,Retailer} from '../lib/ledger';
import type {CashMovement} from '../lib/cash-accounts';
const directory=new Map([['r',{id:'r',name:'Retailer fixture'} as Retailer]]);
function move(id:string,date:string,kind:CashMovement['kind'],amount:number,extra:Partial<CashMovement>={}):CashMovement{return {id,date,kind,amount,account:'albaraka-ct',createdBy:'admin',createdAt:date+'T10:00:00Z',note:'',...extra};}
const movements=[move('opening','2026-11-28','opening',10000),move('deposit','2026-11-30','deposit',2000),move('transfer','2026-12-03','transfer',1000,{from:'albaraka-ct',to:'cash',account:undefined}),move('expense','2026-12-04','expense',400,{direction:'out'}),move('expense-refund','2026-12-05','expense',100,{direction:'in'}),move('vendor','2026-12-06','vendor-payment',600,{account:undefined,from:'albaraka-ct'}),move('return','2026-12-07','sale-return',200),move('handover','2026-12-08','staff-handover',500),move('funding','2026-12-09','finance',450,{direction:'in'}),move('payment','2026-12-10','finance',800,{direction:'out'}),move('withdrawal','2026-12-11','withdrawal',100)];
const receipt:Entry={id:'paid',retailerId:'r',type:'recovery',date:'2026-12-01',createdAt:'2026-12-01T10:00:00Z',note:'',dueDate:'',status:'approved',paymentAccount:'albaraka-ct',amount:3000};
const pending={...receipt,id:'pending',date:'2026-12-02',amount:700,status:'pending' as const};
test('date-range bank statements retain full opening history, signed movements and a running balance',()=>{
 const before=JSON.stringify({movements,receipt,pending});
 const s=bankStatement('albaraka-ct',{balance:12950,pending:700},movements,[receipt,pending],directory,'2026-12-03','2026-12-07');
 assert.equal(s.includesPending,true);assert.equal(s.opening,15700);assert.equal(s.closing,13600);
 assert.deepEqual(s.rows.map(r=>r.balance),[14700,14300,14400,13800,13600]);
 assert.deepEqual(s.rows.map(r=>[r.debit,r.credit]),[[0,1000],[0,400],[100,0],[0,600],[0,200]]);
 assert.equal(s.kind,'Bank');assert.equal(JSON.stringify({movements,receipt,pending}),before);
 const whole=bankStatement('albaraka-ct',{balance:12950,pending:700},movements,[receipt,pending],directory,'2026-11-28','2026-12-11');
 assert.equal(whole.opening,10000);assert.equal(whole.closing,13650);
 assert.match(whole.rows.find(r=>r.reference==='pending')!.description,/Pending/);
});
test('exports ignore staff-held cash, cancelled receipts and unrelated accounts, and deduplicate IDs',()=>{
 const ignored=[{...receipt,id:'staff',paymentAccount:'cash' as const,cashCustody:'staff' as const,createdBy:'staff'},{...receipt,id:'cancelled',status:'cancelled' as const},{...receipt,id:'other',paymentAccount:'cash' as const}];
 const s=bankStatement('albaraka-ct',{balance:12950,pending:700},[...movements,movements[0],move('other','2026-12-01','deposit',100,{account:'cash'})],[receipt,pending,receipt,...ignored],directory,'2026-12-01','2026-12-11');
 assert.equal(s.opening,12000);assert.equal(s.closing,13650);
 assert.equal(s.rows.filter(r=>r.reference==='paid').length,1);
 assert.ok(!s.rows.some(r=>['staff','cancelled','other'].includes(r.reference)));
 const xml=new TextDecoder().decode(statementExcel(s));assert.match(xml,/Bank ledger/);assert.match(xml,/Balance \(PKR\)/);assert.match(xml,/Available/);assert.match(xml,/Includes pending receipts/);
});
test('bank balance labels use available and overdrawn, and incomplete histories cannot be exported',()=>{
 assert.equal(statementBalanceType(500,'Bank'),'Available');assert.equal(statementBalanceType(-500,'Bank'),'Overdrawn');assert.equal(statementBalanceType(0,'Bank'),'Settled');
 assert.throws(()=>bankStatement('albaraka-ct',{balance:12950,pending:700},movements.slice(1),[receipt,pending],directory,'2026-12-01','2026-12-11'),/reconcile/);
 assert.throws(()=>bankStatement('albaraka-ct',{balance:12950,pending:0},movements,[receipt,pending],directory,'2026-12-01','2026-12-11'),/reconcile/);
 assert.throws(()=>bankStatement('albaraka-ct',{balance:12950,pending:700},movements,[receipt,pending],directory,'2026-12-11','2026-12-01'),/date range/);
});
