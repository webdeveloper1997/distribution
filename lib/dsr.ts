import {parseAmount,today} from './ledger';

export type DSRRowInput = {name:string;goods:string;bill:string;cash:string;online:string;balance:string;note:string};
export type DSRRow = {name:string;goods:string;bill:number;cash:number;online:number;balance:number|null;note:string};
export type DSRDraft = {id:string;date:string;salesman:string;route:string;rows:DSRRowInput[];expenses:string;expenseNote:string;handedOver:string};
export type DSR = {createdBy?:string;id:string;date:string;salesman:string;route:string;rows:DSRRow[];expenses:number;expenseNote:string;deposited?:number;handedOver:number;createdAt:string;reviewed:boolean};
export const blankRow=():DSRRowInput=>({name:'',goods:'',bill:'',cash:'',online:'',balance:'',note:''});
export const blankDraft=():DSRDraft=>({id:crypto.randomUUID(),date:today(),salesman:'',route:'',rows:[],expenses:'',expenseNote:'',handedOver:''});
export function optionalAmount(value:string){return !value.trim()||/^0+(\.0{1,2})?$/.test(value.trim())?0:parseAmount(value);}
function text(value:string,label:string,max:number,required=false){const result=value.trim();if(required&&!result)throw Error(`Enter ${label}.`);if(result.length>max)throw Error(`${label} is too long (maximum ${max} characters).`);return result;}
export function makeRow(row:DSRRowInput):DSRRow{
 return {name:text(row.name,'retailer name',200,true),goods:text(row.goods,'goods delivered',1000),bill:optionalAmount(row.bill),cash:optionalAmount(row.cash),online:optionalAmount(row.online),balance:row.balance.trim()?optionalAmount(row.balance):null,note:text(row.note,'retailer note',1000)};
}
export function dsrTotals(report:Pick<DSR,'rows'|'expenses'|'deposited'|'handedOver'>){
 const totals=report.rows.reduce((t,r)=>({sales:t.sales+r.bill,cash:t.cash+r.cash,online:t.online+r.online}),{sales:0,cash:0,online:0});
 return {...totals,received:totals.cash+totals.online,held:totals.cash-report.expenses-(report.deposited??0)-report.handedOver};
}
export function makeDSR(draft:DSRDraft):DSR{
 if(!/^\d{4}-\d{2}-\d{2}$/.test(draft.date)||!Number.isFinite(Date.parse(draft.date+'T00:00:00Z'))||new Date(draft.date+'T00:00:00Z').toISOString().slice(0,10)!==draft.date||draft.date>today())throw Error('Choose a valid report date no later than today.');
 if(!draft.rows.length||draft.rows.length>50)throw Error('Add between 1 and 50 retailers to this report.');
 const report:DSR={id:draft.id,date:draft.date,salesman:text(draft.salesman,'salesman name',200,true),route:text(draft.route,'route name',200,true),rows:draft.rows.map(makeRow),expenses:optionalAmount(draft.expenses),expenseNote:text(draft.expenseNote,'expense details',2000),handedOver:optionalAmount(draft.handedOver),createdAt:new Date().toISOString(),reviewed:false};
 if(report.expenses&&!report.expenseNote)throw Error('Describe the expenses.');
 return report;
}

// Reports are supplied by client devices. Reject malformed nested rows before displaying them.
export function readDSR(data:unknown,id:string):DSR|null{
 try{
  if(!data||typeof data!=='object'||'deletedAt' in data)return null;
  const r=data as DSR;
  if(!Array.isArray(r.rows)||typeof r.reviewed!=='boolean'||typeof r.createdAt!=='string')return null;
  const numeric=(n:unknown)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=10000000000;
  if(![r.expenses,r.deposited??0,r.handedOver].every(numeric))return null;
  for(const row of r.rows)if(!row||![row.bill,row.cash,row.online].every(numeric)||(row.balance!==null&&!numeric(row.balance)))return null;
  const checked=makeDSR({id,date:r.date,salesman:r.salesman,route:r.route,rows:r.rows.map(row=>({name:row.name,goods:row.goods,bill:String(row.bill/100),cash:String(row.cash/100),online:String(row.online/100),balance:row.balance===null?'':String(row.balance/100),note:row.note})),expenses:String(r.expenses/100),expenseNote:r.expenseNote,handedOver:String(r.handedOver/100)});
  const report={...checked,...(r.deposited?{deposited:r.deposited}:{}),createdAt:r.createdAt,reviewed:r.reviewed,...(typeof r.createdBy==='string'?{createdBy:r.createdBy}:{})};
  return report;
 }catch{return null;}
}
