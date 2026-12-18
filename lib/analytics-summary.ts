import {z} from 'zod';
import {divide,oilChannels,profitBridge,type Source} from './management';
import type {businessReport} from './business-report';
import type {Entry} from './ledger';

type Report=ReturnType<typeof businessReport>;
export function buildSummary(d:Source){
 const oil=oilChannels(d);
 return {Oil:oil.Combined,Distribution:oil.Distribution,Wholesale:oil.Wholesale,
  Company:divide(d,'Company').report,Supply:divide(d,'Supply').report,
  credit:d.plans.some(x=>x.plan.type==='scheme')?profitBridge(d):null};
}
export type Summary=ReturnType<typeof buildSummary>;
const num=z.number().int(),text=z.string();
const metrics=z.object({sold:num,returned:num,received:num,ml:num,zic:num,bought:num,zicBought:num,count:num});
const pairs=z.array(z.tuple([text,metrics]));
const shape=z.object({
 total:metrics,team:pairs,products:pairs,productNames:z.array(z.tuple([text,text])),categories:z.array(z.tuple([text,num])),
 expenseDetails:z.array(z.object({id:text,date:text,description:text,createdName:text,categoryName:text,amount:num})),
 issues:text.array(),adjustments:text.array(),invoices:text.array(),cost:num,restored:num,spend:num,pending:num,unknown:num,unknownBrand:num,
 accountEffect:num,vendorEffect:num,writeOff:num,incentives:num,net:num,gross:num.nullable(),result:num.nullable()
});
function compact(r:Report){
 return {...r,team:[...r.team],products:[...r.products],productNames:[...r.productNames],categories:[...r.categories],
  invoices:r.invoices.map(e=>e.id),adjustments:r.adjustments.map(e=>e.id)};
}
export function encodeSummary(s:Summary){
 return JSON.stringify({Oil:compact(s.Oil),Distribution:compact(s.Distribution),Wholesale:compact(s.Wholesale),
  Company:compact(s.Company),Supply:compact(s.Supply),credit:s.credit});
}
export function decodeSummary(body:string,history:Entry[]):Summary{
 const parsed=z.object({Oil:shape,Distribution:shape,Wholesale:shape,Company:shape,Supply:shape,
  credit:z.object({confirmed:num,conditional:num,unmatched:num}).nullable()}).parse(JSON.parse(body));
 const rows=new Map(history.map(e=>[e.id,e]));
 function entry(id:string){
  const e=rows.get(id);
  if(e?.status!=='approved')throw Error('Ledger is still syncing.');
  return e;
 }
 function expand(r:z.infer<typeof shape>):Report{
  const invoices=r.invoices.map(entry),net=invoices.reduce((a,e)=>a+(e.type==='sale-return'?-e.amount:e.amount),0);
  const gross=r.issues.length?null:net-r.cost+r.restored;
  const categoryTotals=new Map<string,number>();
  for(const {categoryName,amount} of r.expenseDetails)categoryTotals.set(categoryName,(categoryTotals.get(categoryName)??0)+amount);
  if(net!==r.net||r.total.sold-r.total.returned!==net||gross!==r.gross||r.result!==(gross===null?null:gross-r.spend+r.accountEffect+r.vendorEffect-r.writeOff+r.incentives)
   ||r.categories.reduce((s,[,v])=>s+v,0)!==r.spend||categoryTotals.size!==r.categories.length
   ||r.categories.some(([name,amount])=>categoryTotals.get(name)!==amount))throw Error('Statement reconciliation failed.');
  return {...r,invoices,adjustments:r.adjustments.map(entry),team:new Map(r.team),products:new Map(r.products),
   productNames:new Map(r.productNames),categories:new Map(r.categories)};
 }
 const {Oil,Distribution,Wholesale,Supply,Company,credit}=parsed;
 for(const key of ['net','cost','restored'] as const){
  if(Oil[key]!==Distribution[key]+Wholesale[key]||Company[key]!==Oil[key]+Supply[key])throw Error('Channel reconciliation failed.');
 }
 if(Company.spend!==Supply.spend+Oil.spend)throw Error('Expense reconciliation failed.');
 return {Oil:expand(Oil),Distribution:expand(Distribution),Wholesale:expand(Wholesale),Supply:expand(Supply),Company:expand(Company),credit};
}
