import test from 'node:test';
import assert from 'node:assert/strict';
import {salesStatement,vendorStatement,type VendorRow} from '../lib/account-statement';
import {statementExcel} from '../lib/statement-export';
import {type Retailer,type Entry} from '../lib/ledger';
const a:Retailer={id:'a',name:'A & B',asOf:'2026-11-28',opening:[100000,0,0,0],phone:'',area:'',location:''};
const directory=new Map([[a.id,a]]);
const entry=(id:string,type:Entry['type'],amount:number,date:string,extra:Partial<Entry>={}):Entry=>({id,retailerId:'a',type,amount,date,createdAt:date,dueDate:'',note:'',...extra});
test('account statement carries prior balances, splits cash turnover, and includes all financial rows in the inclusive range',()=>{
 const entries=[entry('old','sale',12000,a.asOf),entry('1','cash-sale',1200,'2026-11-29'),entry('2','recovery',3500,'2026-11-29',{status:'pending'}),entry('3','sale',4500,'2026-11-29',{status:'cancelled'}),entry('4','sale',2000,'2026-11-30')];
 const s=salesStatement(a,directory,entries,'2026-11-29','2026-11-29');
 assert.equal(s.opening,112000);assert.equal(s.closing,108500);assert.deepEqual(s.rows.map(r=>[r.debit,r.credit,r.balance]),[[1200,1200,112000],[0,3500,108500]]);
 assert.equal(salesStatement(a,directory,[],a.asOf,a.asOf).opening,100000);
 assert.throws(()=>salesStatement(a,directory,[],'2026-02-31',a.asOf));
});
test('merged statement counts prior archive entries once and reconciles at cutover',()=>{
 const b={...a,id:'b',opening:[500,0,0,0]},merged={...a,id:'c',mergeSourceIds:['a','b']};
 const arc={id:'arc',retailerIds:['a'],transactions:[{row:1,type:'Invoice',reference:'Old bill',date:'2026-10-01',debit:96000,credit:0,balance:100000}]};
 const s=salesStatement(merged,new Map([a,b,merged].map(r=>[r.id,r])),[],'2026-10-01',a.asOf,[arc,arc]);assert.equal(s.opening,4000);assert.equal(s.rows[0].reference,'Old bill');assert.equal(s.closing,100500);
});
test('vendor debit/credit tracks advance, credit purchases, settlements and the corrected historical opening',()=>{
 const vendor={id:'v',name:'Vendor',balancePaisa:15000,openingBalancePaisa:-20000};
 const row=(kind:string,amount:number,payment?:string):VendorRow=>({id:kind+(payment??''),vendorId:'v',date:a.asOf,kind,amount,payment});
 const s=vendorStatement(vendor,[row('opening',100),row('purchase',50000,'advance'),row('payment',10000),row('offset',-5000),row('purchase',800,'cash')],a.asOf,a.asOf);
 assert.equal(s.opening,20000);assert.equal(s.closing,-15000);assert.equal(s.rows.length,4);assert.equal(s.rows.find(r=>r.description==='Paid purchase')!.credit,800);
 assert.throws(()=>vendorStatement(vendor,[],a.asOf,a.asOf),/reconcile/);
});
test('Excel preserves numeric amounts and text and includes rows beyond the print limit',()=>{
 const s=salesStatement({...a,accountType:'customer'},directory,Array.from({length:81},(_,i)=>entry('e'+i,'sale',123,a.asOf)),a.asOf,a.asOf);
 const xml=new TextDecoder().decode(statementExcel(s));assert.match(xml,/Closing balance/);assert.match(xml,/A &amp; B/);assert.match(xml,/r="D5" t="inlineStr"/);assert.match(xml,/r="D6" s="2"><v>1.23/);assert.match(xml,/r="A87"/);
});

test('vendor adjustments can turn payables into advances and appear on the correct side of statements',()=>{
 const vendor={id:'v',name:'V',balancePaisa:-1250,openingBalancePaisa:2000,openingDate:a.asOf};
 const row=(id:string,amount:number):VendorRow=>({id,vendorId:'v',date:a.asOf,kind:'adjustment',amount});
 const s=vendorStatement(vendor,[row('1',-3500),row('2',250)],a.asOf,a.asOf);
 assert.equal(s.opening,-2000);assert.equal(s.rows[0].debit,3500);assert.equal(s.rows[1].credit,250);assert.equal(s.closing,1250);
});


test('shared ledger balances use PKR and explicit receivable, payable and settled labels',()=>{
 const s={kind:'Retailer' as const,name:'Fixture',from:'2026-12-01',to:'2026-12-11',opening:250000,closing:0,rows:[{date:'2026-12-10',description:'Advance',reference:'REC-TEST',debit:0,credit:300000,balance:-50000}]};
 const xml=new TextDecoder().decode(statementExcel(s));
 for(const label of ['Balance (PKR)','Balance type','Receivable','Payable','Settled'])assert.ok(xml.includes(label),label);
 assert.doesNotMatch(xml,/>Dr<|>Cr<|Dr \/ Cr/);
});
