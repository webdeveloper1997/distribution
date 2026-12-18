import {test} from 'node:test';
import assert from 'node:assert/strict';
import {businessReport,personalReport,type ReportInput} from '../lib/business-report';
import type {Entry} from '../lib/ledger';
const sale={id:'s',retailerId:'c',date:'2026-12-02',createdBy:'h',createdName:'Hassan',type:'sale',status:'approved',amount:900,discountPaisa:100,items:[
 {productId:'z',name:'ZIC',quantityPieces:2,volumeMl:700,amount:600},
 {productId:'o',name:'Other',quantityPieces:1,volumeMl:3000,amount:400}
]} as Entry;
const returned={...sale,id:'r',type:'sale-return',amount:200,returnInfo:{productId:'z',quantityPieces:1,brandId:'zic'}} as Entry;
const source:ReportInput={
 entries:[sale,sale,returned,{...sale,id:'p',status:'pending'},{...sale,id:'x',status:'cancelled'},
 {...sale,id:'receipt',type:'recovery',amount:300},{...sale,id:'a',type:'adjustment',amount:-100}],
 costs:new Map([['s',{entryId:'s',revenuePaisa:900,costPaisa:600}],['r',{entryId:'r',revenueReversalPaisa:200,cogsReversalPaisa:120}]]),
 catalog:new Map([['z',{volumeMl:700,brandId:'zic',kind:'fluid',name:'ZIC'}]]),
 purchases:[{kind:'purchase',vendorId:'v',items:sale.items}],
 expenses:[{status:'approved',categoryName:'Rent',amount:100},{status:'cancelled',categoryName:'Fuel',amount:700}],
 customers:new Set(['c']),staff:new Map()
};
test('report reconciles cost, stock restoration, independent receipts and spending',()=>{
 const r=businessReport(source);
 assert.deepEqual([r.net,r.gross,r.result,r.spend,r.adjustments.length],[700,220,120,100,1]);
 assert.deepEqual([r.total.ml,r.total.zic,r.total.zicBought,r.total.bought],[3700,700,1400,4400]);
 assert.equal(r.team.get('Imran')?.sold,900);
 assert.equal(r.team.get('Hassan')?.received,300);
 assert.equal(r.total.count,1);
});
test('missing or inconsistent costs withhold profit and damaged returns restore zero cost',()=>{
 const costs=new Map(source.costs);
 costs.delete('r');
 assert.equal(businessReport({...source,costs}).result,null);
 costs.set('r',{entryId:'r',revenueReversalPaisa:200,cogsReversalPaisa:0});
 assert.equal(businessReport({...source,costs}).result,0);
 costs.set('s',{entryId:'s',revenuePaisa:901,costPaisa:600});
 assert.equal(businessReport({...source,costs}).gross,null);
});
test('personal ZIC sales isolate discounted mixed invoice lines and exclude other authors',()=>{
 const r=personalReport([sale,{...sale,id:'other',createdBy:'t'},{...sale,id:'p',status:'pending'}],'h','2026-12',new Set(['z']));
 assert.equal(r.sales,540);
 assert.deepEqual([...r.volumes],[['ZIC',1400]]);
 assert.equal(personalReport([sale],'h','2026-11').sales,0);
});

import {capital,checkPlan,divide,incentive,insights,profitBridge,terms,type Source,type Scheme} from '../lib/management';
const scheme:Scheme={title:'Q4',vendor:'v',from:'2026-10-01',to:'2026-12-25',target:1400,extra:null,carry:0,carryCredit:0,basis:'Purchases',rates:[{product:'z',price:10000,from:'2026-12-01',to:'2026-12-02'}],exclude:[],bonusOnlyRated:false,confirmed:null,used:0,reference:''};
function fixture():Source{
 return {...source,catalog:new Map(source.catalog).set('o',{brandId:'other',volumeMl:3000,name:'Other',kind:'fluid'}),entries:[sale],history:[sale],stock:[],directory:new Map(),vendors:[],cash:10000,bank:[],plans:[],from:'2026-12-01',to:'2026-12-15',now:'2026-12-15',
 costs:new Map([['s',{...source.costs.get('s')!,allocations:[{id:'p',productId:'z',pieces:1,costPaisa:200},{id:'opening',productId:'o',pieces:1,costPaisa:400}]}]]),
 expenses:[{id:'rent',status:'approved',categoryName:'Rent',amount:100,date:'2026-12-02',description:'Desk'}],
 purchases:[{...source.purchases[0],id:'p',amount:1000,date:'2026-12-02',number:'P',payment:'credit'}]};
}
test('scheme respects vendor, pack size, rate dates, threshold, additions and returns',()=>{
 const d=fixture(),r=incentive(d,scheme);
 assert.deepEqual([r.volume,r.gap,r.scenario(0),r.scenario(1000),r.scenario(2000)],[1400,0,14000,15400,16800]);
 assert.equal(incentive(d,{...scheme,vendor:'other'}).volume,0);
 assert.equal(incentive(d,{...scheme,exclude:['z']}).base,0);
 d.history.push(returned);
 assert.equal(incentive(d,{...scheme,basis:'Sales'}).volume,700);
 assert.throws(()=>terms.parse({...scheme,rates:[...scheme.rates,...scheme.rates]}));
 assert.throws(()=>checkPlan('op-scheme-injected',{type:'scheme',terms:scheme}));
 assert.throws(()=>checkPlan('admin-claim-1',{type:'claim',title:'Prior',vendor:'v',due:100,issued:90,used:91}));
});
test('credit follows sold purchase lots once and prior balance stays outside profit',()=>{
 const d=fixture();
 d.plans=[{id:'admin-scheme-1',version:1,plan:{type:'scheme',terms:scheme}},{id:'admin-claim-1',version:1,plan:{type:'claim',title:'Prior',vendor:'v',due:5600000,issued:0,used:0}}];
 assert.equal(profitBridge(d).conditional,7000);
 d.plans[0].plan={type:'scheme',terms:{...scheme,confirmed:14000,used:12000}};
 assert.deepEqual(profitBridge(d),{confirmed:7000,conditional:0,unmatched:0});
});
test('supply orders split expenses without duplicating company cost or sales',()=>{
 const d=fixture(),job='op-order-1';
 d.plans=['es','xrent','vp'].map(k=>({id:'op-allocation-'+k,version:1,plan:{type:'allocation',line:'Supply',job,...(k==='xrent'?{share:40}:{})}}));
 assert.equal(divide(d,'Supply').report.result,260);
 assert.equal(divide(d,job).report.result,260);
 assert.equal(divide(d,'Oil').report.result,-60);
 assert.equal(divide(d,'Company').report.result,200);
 const summary=decodeSummary(encodeSummary(buildSummary(d)),d.history);
 assert.deepEqual(summary.Supply.expenseDetails.map(e=>e.amount),[40]);
 assert.deepEqual(summary.Oil.expenseDetails.map(e=>e.amount),[60]);
 assert.deepEqual(summary.Company.expenseDetails.map(e=>e.amount),[100]);
 assert.equal(incentive(d,scheme).volume,0);
});
test('Supply tags and the Supply expense category classify reporting automatically',()=>{
 const d=fixture();
 d.plans=[
  {id:'op-party-cc',version:1,plan:{type:'party',line:'Supply'}},
  {id:'op-party-vv',version:1,plan:{type:'party',line:'Supply'}},
 ];
 d.expenses[0].categoryId='supply-business-expenses';
 const summary=decodeSummary(encodeSummary(buildSummary(d)),d.history);
 assert.deepEqual([summary.Oil.net,summary.Oil.spend,summary.Supply.net,summary.Supply.spend,summary.Company.result],[0,0,900,100,200]);
 assert.equal(summary.Supply.total.zicBought,1400);
 assert.equal(incentive(d,scheme).volume,0);
 d.plans[0].plan={type:'party',line:'Both'};
 assert.equal(divide(d,'Oil').report.net,900);
 d.plans.push({id:'op-allocation-es',version:1,plan:{type:'allocation',line:'Supply',job:'op-order-old'}});
 assert.equal(divide(d,'Supply').report.net,900);
});
test('forecast counts bank maturity once and excludes closed plans and unlikely receipts from firm cash',()=>{
 const d=fixture();
 d.bank=[{name:'Bank',maturityDate:'2026-12-23',outstandingPaisa:4000}];
 d.plans=[false,true].map(closed=>({id:String(closed),version:1,plan:{type:'flow',title:'Receipt',date:'2026-12-18',direction:'In',amount:1000,certain:false,closed}}));
 const {forecast}=capital(d,[],0);
 assert.deepEqual(forecast.map(f=>f.closing),[10000,6000,6000,6000]);
 assert.equal(forecast[0].likely,1000);
});
test('customer balances include prior advances and product profit uses FIFO allocations',()=>{
 const d=fixture();
 d.directory.set('c',{id:'c',name:'Test',opening:[-300,0,0,0],asOf:'2026-11-28'} as any);
 d.stock=[{id:'z',name:'ZIC',quantityPieces:2,costBasis:'piece',costPaisa:100,brandId:'zic'} as any];
 const a=insights(d);
 assert.equal(a.customers[0].profit,300);
 assert.equal(a.customers[0].balance,600);
 assert.equal(a.stock[0].gross,340);
 assert.equal(a.stock[0].cover,null);
});
test('staff attribution corrections apply separately without changing the underlying journal',()=>{
 const d=fixture();
 d.entries.push({...sale,type:'recovery',id:'receipt',amount:200});
 d.plans=[{id:'op-allocation-ereceipt',version:1,plan:{type:'allocation',actor:'Tajammul',job:'',line:'Oil'}}];
 const {report}=divide(d,'Company');
 assert.equal(report.team.get('Imran')?.sold,900);
 assert.equal(report.team.get('Tajammul')?.received,200);
 assert.equal(d.entries[1].createdName,'Hassan');
});

import {confirmedLedger,creditLedger,type Retailer} from '../lib/ledger';
test('customer aging includes legacy recoveries and reconciles to the confirmed retailer ledger',()=>{
 const d=fixture();
 const retailer={id:'legacy',name:'Legacy balance fixture',opening:[0,30970000,0,0],asOf:'2026-11-01',balanceVerified:true} as Retailer;
 d.directory=new Map([[retailer.id,retailer]]);
 d.entries=[];
 d.history=[{id:'old-recovery',retailerId:retailer.id,type:'recovery',amount:10000000,date:'2026-11-19',createdAt:'2026-11-19T12:00:00Z'},
 ...(['pending','cancelled'] as const).map(status=>({id:status,retailerId:retailer.id,type:'recovery',amount:5000000,date:'2026-12-02',createdAt:'2026-12-02T12:00:00Z',status}))] as Entry[];
 const row=insights(d).customers[0];
 assert.equal(row.balance,20970000);
 assert.equal(row.overdue,20970000);
 assert.equal(row.balance,confirmedLedger(retailer,d.history,d.now,d.directory).balance);
 assert.equal(capital(d,[row],0).receivable,20970000);
});

test('old recoveries clear opening debt while a new credit sale can have a current balance without overdue debt',()=>{
 const d=fixture(),r={id:'oil',name:'Mixed age fixture',asOf:'2026-10-01',opening:[0,30706000,0,0]} as Retailer;
 d.directory=new Map([[r.id,r]]);
 d.history=[
 {id:'old-one',type:'recovery',amount:17948500,date:'2026-10-25'},
 {id:'old-two',type:'recovery',amount:12491500,date:'2026-11-08'},
 {id:'new-sale',type:'sale',amount:2584000,date:'2026-12-13',status:'approved'},
 {id:'new-recovery',type:'recovery',amount:1500000,date:'2026-12-13',status:'approved'}
 ].map(e=>({...e,retailerId:r.id,createdAt:e.date+'T12:00:00Z'})) as Entry[];
 const row=insights(d).customers[0];
 assert.equal(row.balance,1350000);
 assert.equal(row.overdue,0);
 assert.equal(row.balance,confirmedLedger(r,d.history,d.now,d.directory).balance);
});

test('merged account aging retains original legacy histories and matches the shared ledger',()=>{
 const d=fixture(),a={id:'a',name:'Source',asOf:'2026-10-01',opening:[0,100000,0,0],mergedInto:'root'} as Retailer;
 const root={id:'root',name:'Merged',asOf:'2026-12-01',opening:[0,0,0,0],mergeSourceIds:['a'],mergedAt:'2026-12-01T12:00:00Z'} as Retailer;
 d.directory=new Map([[a.id,a],[root.id,root]]);
 d.history=[
 {id:'legacy',retailerId:a.id,type:'recovery',amount:40000,date:'2026-11-01',createdAt:'2026-11-01T12:00:00Z'},
 {id:'late-source',retailerId:a.id,type:'recovery',amount:10000,date:'2026-12-02',createdAt:'2026-12-02T12:00:00Z',status:'approved'}
 ] as Entry[];
 const row=insights(d).customers[0],expected=creditLedger(root,d.history,d.now,d.directory);
 assert.equal(insights(d).customers.length,1);
 assert.deepEqual([row.balance,row.overdue],[expected.balance,expected.overdue]);
 assert.equal(row.balance,50000);
});

import {oilChannels} from '../lib/management';
test('oil channels reconcile after returns, explicit overrides and supply exclusions',()=>{
 const d=fixture();
 d.entries.push({...returned,returnInfo:{...returned.returnInfo!,sourceSaleId:'s'}},{...sale,id:'w',type:'cash-sale'}, {...sale,id:'supply'}, {...sale,id:'pending',status:'pending'});
 d.costs.set('w',{entryId:'w',revenuePaisa:900,costPaisa:990});
 d.costs.set('r',source.costs.get('r')!);
 d.plans=['s','supply'].map(id=>({id:'op-allocation-e'+id,version:1,plan:{type:'allocation',line:id==='s'?'Oil':'Supply',job:'',wholesale:false}}));
 const {Combined:c,Distribution:a,Wholesale:b}=oilChannels(d);
 assert.deepEqual([a.net,a.gross,b.net,b.gross,c.net,c.gross,c.result],[700,220,900,-90,1600,130,30]);
 assert.equal(a.spend+b.spend,0);
 d.costs.delete('w');
 const r=oilChannels(d);
 assert.deepEqual([r.Combined.gross,r.Distribution.gross,r.Wholesale.gross],[null,220,null]);
});

import {reportSession,vendorWindow} from '../lib/report-session';
test('expense analytics groups historical and new expenses under the current category name',async()=>{
 const saved={date:'2026-12-02',status:'approved',categoryId:'petrol',categoryName:'Traveling Expense',amount:300};
 const session=reportSession('2026-12-01','2026-12-31',async name=>{
  const rows=name==='expenseCategories'?[{id:'petrol',name:'Imran Petrol',active:false}]:name==='expenses'?[
   {id:'old',...saved},{id:'new',...saved,categoryName:'Imran Petrol',amount:200},
   {id:'legacy',...saved,categoryId:'missing',categoryName:'Other Expense',amount:100}
  ]:[];
  return rows.map(({id,...data})=>({id,data:()=>data})) as unknown as Awaited<ReturnType<Parameters<typeof reportSession>[2]>>;
 });
 const report=buildSummary(await session.load('Team',[],new Map())).Oil;
 assert.deepEqual([...report.categories],[['Imran Petrol',500],['Other Expense',100]]);
 assert.equal(report.spend,600);
 assert.equal(saved.categoryName,'Traveling Expense');
});
test('analytics retains the selected period and all purchase windows, ignoring sales-only schemes',()=>{
 const plans=[scheme,{...scheme,from:'2025-01-01',basis:'Sales' as const}].map((terms,i)=>({id:String(i),version:1,plan:{type:'scheme' as const,terms}}));
 assert.deepEqual(vendorWindow('2026-12-01','2026-12-31',plans),{from:'2026-10-01',to:'2026-12-31'});
 assert.deepEqual(vendorWindow('2026-09-01','2026-09-02',plans),{from:'2026-09-01',to:'2026-12-25'});
});
test('failed cash reads never produce a zero balance report or poison the retry',async()=>{
 let count=0;
 const session=reportSession('2026-12-01','2026-12-31',async name=>{
  if(name==='cashAccounts'&&++count===1)throw Error('offline');
  return [];
 });
 await assert.rejects(session.load('Cash',[],new Map()),/offline/);
 await session.load('Cash',[],new Map());
 assert.equal(count,2);
});

import {buildSummary,encodeSummary,decodeSummary} from '../lib/analytics-summary';
test('saved reports preserve all channel, volume, cost and credit figures without duplicating ledger notes',()=>{
 const d=fixture();
 d.plans=[{id:'admin-scheme-q',version:1,plan:{type:'scheme',terms:scheme}}];
 const s=buildSummary(d),body=encodeSummary(s);
 assert.deepEqual(decodeSummary(body,d.history),s);
 assert.throws(()=>decodeSummary(body,[]));
 const corrupt=JSON.parse(body);
 corrupt.Oil.net++;
 assert.throws(()=>decodeSummary(JSON.stringify(corrupt),d.history));
 const expenseMismatch=JSON.parse(body);
 expenseMismatch.Oil.expenseDetails[0].amount++;
 assert.throws(()=>decodeSummary(JSON.stringify(expenseMismatch),d.history),/reconciliation/);
});
test('pending differences stay separate and archived accounts leave company reports',()=>{
 const d=fixture();
 d.directory.set('c',{id:'c',name:'Shop',opening:[0,0,0,0],asOf:'2026-11-28'} as Retailer);
 d.history.push({...sale,date:'2026-12-03',id:'pending',type:'recovery',status:'pending',amount:500});
 const row=insights(d).customers[0];
 assert.deepEqual([row.balance,row.pendingDelta],[900,-500]);
 d.costs.get('s')!.entryId='other';
 assert.equal(insights(d).customers[0].profit,null);
 d.directory.get('c')!.deletedAt='2026-12-05';
 assert.equal(insights(d).customers.length,0);
 assert.equal(buildSummary(d).Company.net,0);
});

import {quarterSchedule} from '../lib/pnl';
test('only explicitly posted adjustments affect net profit and vendor direction reverses',()=>{
 const d=fixture();d.to='2026-12-31';
 const adjustment={...sale,date:'2026-12-17',type:'adjustment' as const,id:'waive',note:'waiver',amount:-150,pnl:true};
 d.entries.push(adjustment,{...adjustment,id:'old',date:'2026-12-16'},{...adjustment,id:'dis',note:'DIS',pnl:undefined},
  {...adjustment,id:'correction',pnl:false},{...adjustment,id:'offset',offsetId:'offset'},{...adjustment,id:'pending',status:'pending'},
  {...adjustment,id:'gain',amount:50,retailerId:'retailer'});
 d.history=d.entries;
 const supplier={...d.purchases[0],kind:'adjustment',date:adjustment.date,amount:-350,id:'vendor',pnl:true};
 d.purchases.push(supplier,{...supplier,id:'cost',amount:100},{...supplier,id:'previous',pnl:undefined});
 const r=buildSummary(d);
 assert.equal(r.Oil.gross,300);
 assert.equal(r.Oil.accountEffect,-100);
 assert.equal(r.Oil.vendorEffect,250);
 assert.equal(r.Oil.result,350);
 assert.equal(r.Company.result,350);
 assert.equal(r.Wholesale.result,150);
 assert.equal(r.Distribution.result,50);
 assert.deepEqual(decodeSummary(encodeSummary(r),d.history),r);
});
test('recognized incentives reconcile across three months, full quarter and partial ranges',()=>{
 const d=fixture(),s={...scheme,confirmed:10001,used:9999,pnlTiming:'monthly' as const};
 const plan={type:'scheme' as const,terms:s};
 d.plans=[{id:'admin-scheme-q',version:1,plan},{id:'admin-claim-old',version:1,plan:{type:'claim',title:'Old',vendor:'v',due:5600000,issued:5600000,used:0}}];
 assert.deepEqual(quarterSchedule(s),[{date:'2026-10-31',amount:3333},{date:'2026-11-30',amount:3333},{date:'2026-12-25',amount:3335}]);
 assert.equal(divide(d,'Oil').report.incentives,0);
 d.to='2026-12-25';
 assert.equal(divide(d,'Oil').report.incentives,3335);
 d.from='2026-10-01';
 const r=buildSummary(d);
 assert.deepEqual([r.Oil.incentives,r.Company.incentives,r.Supply.incentives,r.Wholesale.incentives],[10001,10001,0,0]);
 assert.equal(r.Company.result,10201);
 assert.deepEqual(quarterSchedule({...s,pnlTiming:'end'}),[{date:s.to,amount:10001}]);
 assert.deepEqual(quarterSchedule({...s,confirmed:null}),[]);
});
test('archive excludes merged history and only the explicit write-off counts until restoration',()=>{
 const d=fixture();d.to='2026-12-31';
 d.directory.set('c',{id:'c',mergedInto:'root'} as Retailer);
 d.directory.set('root',{id:'root',deletedAt:'2026-12-17'} as Retailer);
 assert.equal(buildSummary(d).Oil.net,0);
 d.plans=[{id:'op-writeoff-root',version:1,plan:{type:'writeoff',retailer:'root',date:'2026-12-17',amount:400}}];
 const r=buildSummary(d);
 assert.deepEqual([r.Company.result,r.Oil.result,r.Supply.result],[-500,-500,0]);
 delete d.directory.get('root')!.deletedAt;
 assert.equal(buildSummary(d).Company.result,200);
});

import {fieldReports,fieldAudience} from '../lib/field-sales';
test('Oil and ZIC sales summaries split approved channels and keep management data private',()=>{
 const directory=new Map([['c',{id:'c'}],['w',{id:'w',accountType:'customer'}],['a',{id:'a',deletedAt:true}]]) as unknown as Map<string,import('../lib/ledger').Retailer>;
 const entries:Entry[]=[...source.entries,{...sale,id:'w',retailerId:'w'},{...sale,id:'a1',retailerId:'a'},{...sale,id:'supply'}];
 const reports=fieldReports(entries,directory,[{id:'op-allocation-esupply',version:1,plan:{type:'allocation',line:'Supply',job:'Order'}}],source.catalog,new Map([['h','Hassan']]));
 const oil=reports.get('oil-2026-12')!,zic=reports.get('zic-2026-12')!;
 assert.equal(oil.Combined.total.sales,1800);
 assert.equal(oil.Combined.total.returns,200);
 assert.equal(oil.Distribution.people.find(p=>p.name==='Hassan')?.receipts,300);
 assert.equal(oil.Wholesale.total.sales,900);
 assert.equal(zic.Combined.total.receipts,0);
 assert.equal(zic.Combined.total.ml,2100);
 assert.equal(zic.Distribution.total.returns,200);
 assert.equal(zic.Wholesale.total.sales,540);
 assert.equal(zic.Combined.products.length,1);
 assert.doesNotMatch(JSON.stringify(zic),/Other|profit|cost|margin|retailerId|customerBalance|createdBy/i);
 assert.equal(fieldAudience('salesman','Tariq'),undefined);
 assert.equal(fieldAudience('salesman','Tajammul'),'oil');
 assert.equal(fieldAudience('zic-salesperson','Hassan'),'zic');
});

import {retailerCoverage} from '../lib/retailer-coverage';
test('retailer coverage counts active retailers once across sales and recoveries',()=>{
 const shop=(id:string,fields:Partial<Retailer>={})=>[id,{id,...fields} as Retailer] as const;
 const directory=new Map([
  shop('sale'),shop('recovery'),shop('both'),shop('untouched'),
  shop('old',{mergedInto:'both'}),shop('archive',{deletedAt:'2026-12-02'}),shop('customer',{accountType:'customer'})
 ]);
 const entry=(retailerId:string,type:Entry['type'],fields:Partial<Entry>={}):Entry=>({...sale,retailerId,type,...fields});
 const entries=[
  entry('sale','cash-sale'),entry('sale','sale'),entry('recovery','recovery'),
  entry('both','sale'),entry('old','recovery'),entry('untouched','sale',{status:'pending'}),
  entry('untouched','recovery',{date:'2026-11-30'}),entry('untouched','cash-sale',{date:'2026-12-19'}),
  entry('untouched','sale',{status:'cancelled'}),entry('untouched','sale-return'),
  entry('archive','sale'),entry('customer','sale'),entry('missing','sale')
 ];
 assert.deepEqual(retailerCoverage(entries,directory,'2026-12-01','2026-12-18'),{
  active:4,touched:3,saleOnly:1,recoveryOnly:1,both:1,untouched:1
 });
});
