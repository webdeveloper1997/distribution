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
