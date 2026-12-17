import {test} from 'node:test';
import assert from 'node:assert/strict';
import {layoutDailyReport,type ReportDraw} from '../lib/settlement-report-layout';
import type {DailyReport} from '../lib/settlement-report';
const measure=(value:string,size:number)=>Array.from(value).length*size*0.51;
function fixture(count=25):DailyReport{return {date:'2026-11-29',version:2,approvedName:'Muhammad',approvedAt:'2026-11-30T13:00:00Z',accounts:Array.from({length:count},(_,i)=>({id:'r'+i,name:'Retailer '+i,customer:false,opening:100000,balance:150000,credit:75000,cashSales:0,recoveries:25000,cash:0,online:25000,records:[{id:'s'+i,reference:'INV-'+(1000+i),kind:'Credit sale',author:'Tajammul',amount:75000,discount:0,payment:'',goods:['ZIC M3 700 ml · 6 pieces (0 cartons + 6 loose)','ZIC M5 1 L · 3 pieces (0 cartons + 3 loose)'],note:''},{id:'p'+i,reference:'REC-'+(1000+i),kind:'Recovery',author:'Tajammul',amount:25000,discount:0,payment:'Albaraka Chaudhary Traders',goods:[],note:''}]})),totals:{returns:0,creditSales:1875000,cashSales:0,recoveries:625000,discounts:0,cash:0,staffCash:0,online:{'albaraka-ct':625000},unassigned:0,expenses:0,pending:0},expenses:[],handovers:[],cash:{staffExpenses:0,companyExpenses:0,directReceipts:0,handedOver:0,netCollected:0,companyMovement:0},channels:[{id:'albaraka-ct',name:'Albaraka Chaudhary Traders',received:625000,expenses:0,net:625000}]};}
const text=(pages:ReportDraw[][])=>pages.flat().filter(d=>d.kind==='text').map(d=>d.value).join('\n');
test('25 sale-and-recovery accounts fit two readable pages without changing report data',()=>{
 const report=fixture(),before=structuredClone(report),pages=layoutDailyReport(report,measure),output=text(pages);
 assert.ok(pages.length<=2);assert.deepEqual(report,before);
 for(let i=0;i<25;i++){assert.match(output,new RegExp('Retailer '+i+'(?:\\n|$)'));assert.match(output,new RegExp('INV-'+(1000+i)));assert.match(output,new RegExp('REC-'+(1000+i)));}
 for(const p of pages){assert.ok(p.some(d=>d.kind==='text'&&d.value==='DAILY SALES REPORT'));for(const d of p)if(d.kind==='text'){assert.ok(d.size>=17);assert.ok(d.y>=0&&d.y<=1655);}}
 assert.match(output,/DAY-END SUMMARY/);assert.match(output,/CASH RECONCILIATION/);assert.match(output,/Albaraka CT/);assert.match(output,/Albaraka Chaudhary Traders/);
});
test('split online receipts retain each method, recorder, discount and expense source',()=>{
 const report=fixture(1),row=report.accounts[0];row.records.push({...row.records[1],id:'ep',reference:'REC-2000',author:'Hassan',payment:'Muhammad Easypaisa',amount:5000});row.records[0].discount=50;report.channels.push({id:'muhammad-easypaisa',name:'Muhammad Easypaisa',received:5000,expenses:1000,net:4000});report.expenses=[{id:'fuel',categoryName:'Fuel',description:'Petrol for route',amount:1000,account:'muhammad-easypaisa',createdName:'Imran'} as DailyReport['expenses'][number]];
 const output=text(layoutDailyReport(report,measure));for(const value of ['Albaraka CT','M. Easypaisa','Muhammad Easypaisa','Hassan','REC-2000','discount 0.5','Petrol for route','Imran','40'])assert.ok(output.includes(value),value);
});
test('oversized rows and long expense notes continue without clipping or discarding content',()=>{
 const report=fixture(1);report.accounts[0].records[0].goods=Array.from({length:90},(_,i)=>`ProductToken${String(i).padStart(3,'0')} `+'UnbrokenProductName'.repeat(8));report.expenses=[{categoryName:'Long note',description:'ExpenseText '.repeat(350),amount:1234,account:'cash',createdName:'Imran'} as DailyReport['expenses'][number]];
 const pages=layoutDailyReport(report,measure),output=text(pages);assert.ok(pages.length>2);for(let i=0;i<90;i++)assert.equal(output.split(`ProductToken${String(i).padStart(3,'0')}`).length-1,1);assert.equal(output.split('ExpenseText').length-1,350);
 for(const p of pages)for(const draw of p)if(draw.kind==='text')assert.ok(draw.y<=1600||draw.y===1655,'text inside body or footer');
 assert.match(output,/\(cont\.\)/);
});

test('item-wise totals fit with a typical 25-account DSR, preserve returns and never drop products',()=>{const report=fixture();report.itemSales={items:Array.from({length:14},(_,i)=>({productId:'p'+i,name:'ProductSummary'+String(i).padStart(2,'0')+' Engine Oil 1L',soldPieces:30+i,returnedPieces:i===2?2:0,salesPaisa:120000+i,discountPaisa:0,returnPaisa:i===2?1000:0,netSalesPaisa:120000+i-(i===2?1000:0)})),unitemizedSalesPaisa:0,unitemizedReturnPaisa:0};const pages=layoutDailyReport(report,measure),output=text(pages);assert.ok(pages.length<=2,`Expected up to two pages, got ${pages.length}`);assert.match(output,/ITEM-WISE SALES/);assert.match(output,/Returned: 2 pcs/);for(let i=0;i<14;i++)assert.equal(output.split('ProductSummary'+String(i).padStart(2,'0')).length-1,1);for(const draw of pages.flat())if(draw.kind==='text'){assert.ok(draw.size>=17);assert.ok(draw.y<=1600||draw.y===1655);}});

import {summaryReportFixture} from './fixtures/dsr-summary';
test('50 product lines retain separate readable quantity and rate lines with complete summaries',()=>{const report=summaryReportFixture(),pages=layoutDailyReport(report,measure),output=text(pages);assert.ok(pages.length<=3,`Expected up to three readable pages, got ${pages.length}`);assert.match(output,/ITEM-WISE SALES/);assert.equal(report.itemSales!.items.length,14);assert.equal(report.itemSales!.items.reduce((n,r)=>n+r.netSalesPaisa,0),report.totals.creditSales+report.totals.cashSales);});

test('large item summaries continue with every product retained and readable text',()=>{const report=fixture(1);report.itemSales={items:Array.from({length:120},(_,i)=>({productId:'p'+i,name:'TotalToken'+String(i).padStart(3,'0')+' '+('Long oil product name '.repeat(4)),soldPieces:10000000,returnedPieces:i%5===0?2:0,salesPaisa:1000000000,discountPaisa:0,returnPaisa:0,netSalesPaisa:1000000000})),unitemizedSalesPaisa:0,unitemizedReturnPaisa:0};const pages=layoutDailyReport(report,measure),output=text(pages);assert.ok(pages.length>2);assert.match(output,/ITEM-WISE SALES \(cont\.\)/);for(let i=0;i<120;i++)assert.equal(output.split('TotalToken'+String(i).padStart(3,'0')).length-1,1);for(const draw of pages.flat())if(draw.kind==='text'){assert.ok(draw.size>=17);assert.ok(draw.y<=1600||draw.y===1655);}});

test('DSR places quantity and per-piece PKR price together below the product name',()=>{
 const report=fixture(1);report.accounts[0].records[0].goods=['Long product name with packaging 20W-50 3L · 1 pcs × 800'];
 const draws=layoutDailyReport(report,measure).flat().filter((d):d is Extract<ReportDraw,{kind:'text'}>=>d.kind==='text');
 const rate=draws.find(d=>d.value==='1 piece · 800 PKR/pc');
 assert.ok(rate,'Quantity and rate must share their own complete line');
 assert.ok(draws.some(d=>d.value.includes('20W-50 3L')&&d.y<rate.y));
 assert.ok(!draws.some(d=>d.value==='1'||d.value==='800'));
 report.accounts[0].records[0].goods=['Oil\n6 pieces · 800 PKR/pc'];
 assert.match(text(layoutDailyReport(report,measure)),/6 pieces · 800 PKR\/pc/);
});

test('the DSR PDF discloses a cash collection transferred via a staff wallet',()=>{
 const report=fixture();
 report.walletTransfers=[{id:'split',recipient:'Tajammul',amount:250000,account:'muhammad-easypaisa',verified:true}];
 const output=text(layoutDailyReport(report,measure));
 assert.match(output,/Less: cash moved to staff wallets/);
 assert.match(output,/Tajammul · Deposited to Muhammad\s+Easypaisa/);
});
