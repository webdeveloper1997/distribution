import {z} from 'zod';
import {cashAccountId,paymentAccountId,type CashAccountId,type PaymentAccountId} from './cash-accounts';
import {validBusinessDate,validateExpense,type Expense} from './expenses';
import {makeTradeLine,tradeTotal} from './stock-trade';
import {saleTotal} from './sale-discount';
import type {Entry} from './ledger';
import {validateVisit} from './retailer-visit';
import {validateSplitRecovery} from './recovery-split';

const key=z.string().min(1).max(400).regex(/^[^/]+$/),id=z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const date=z.string().refine(validBusinessDate),amount=z.number().int().positive().max(1e10),note=z.string().max(1000),account=z.custom<CashAccountId>(cashAccountId);
const items=z.array(z.object({productId:key,name:z.string().min(1).max(200),quantityPieces:amount,priceBasis:z.enum(['piece','carton']),pricePaisa:z.number().int(),unitPrice:z.string().optional(),piecesPerCarton:amount,volumeMl:amount.nullable(),brandName:z.string().optional(),stockLocation:z.enum(['office','warehouse']).optional()}).transform(makeTradeLine)).max(8);
const entry=z.object({id,walletReceipt:z.literal(true).optional(),pnl:z.boolean().optional(),retailerId:key,date,type:z.enum(['sale','cash-sale','recovery','adjustment']),amount:z.number().int().min(-1e10).max(1e10),paymentAccount:z.custom<PaymentAccountId>(paymentAccountId).optional(),note,createdAt:z.string().datetime(),dueDate:z.literal(''),items:items.optional(),discountPaisa:z.number().int().nonnegative().optional()});
const schema=z.discriminatedUnion('kind',[
 z.object({kind:z.literal('ledger'),rows:z.array(entry).min(1).max(3)}),
 z.object({kind:z.literal('handover'),id,transferId:id,version:amount,amount,date,note,senderId:key}),
 z.object({kind:z.literal('bank-payment'),id,financeId:key,account:z.literal('albaraka-ct'),amount,date,note}),
 z.object({kind:z.literal('transfer'),id,from:account,to:account,amount,date,note}),
 z.object({kind:z.enum(['deposit','withdrawal']),id,account,amount,date,note}),
 z.object({kind:z.enum(['purchase','payment']),id,vendorId:key,items,amount:z.number().int().nonnegative().max(1e10),payment:z.enum(['credit','advance','cash']),account,date,note}),
 z.object({kind:z.literal('adjustment'),pnl:z.boolean().optional(),vendorId:key,id,date,amount:z.number().int().min(-1e10).max(1e10),reason:note}),
 z.object({kind:z.literal('move'),id,productId:key,version:z.number().int(),delta:z.number().int(),date}),
 z.object({kind:z.literal('expense'),id,date,categoryId:key,categoryName:z.string(),amount,description:note,account:z.union([account,z.literal('staff')]),staffId:z.string().regex(/^[^/]*$/),staffName:z.string(),staffVisible:z.boolean(),createdAt:z.string().datetime()})
]);
export type RequestBody=z.infer<typeof schema>;
export type Approval={id:string;uid:string;body:string;status:'pending'|'approved'|'cancelled';data:RequestBody|null};
export function expenseRow(data:Extract<RequestBody,{kind:'expense'}>,uid:string):Expense{
 const {kind,...fields}=data;
 return validateExpense({...fields,origin:'expenses',createdBy:uid,createdName:'Accountant',version:1,status:'pending'});
}
export function parseRequest(body:string):RequestBody{
 const data=schema.parse(JSON.parse(body));
 if(data.kind==='expense')expenseRow(data,'');
 if(data.kind==='purchase')data.amount=tradeTotal(data.items);
 if(data.kind==='payment'&&(!data.amount||data.items.length||data.payment!=='cash'))throw Error('Check payment details.');
 if(data.kind==='transfer'&&data.from===data.to)throw Error('Choose different accounts.');
 if(data.kind==='ledger'){
  const [first,second,third]=data.rows;
  for(const row of data.rows){
   const sale=row.type==='sale'||row.type==='cash-sale';
   if(row.pnl!==undefined&&row.type!=='adjustment'||!row.amount||row.type!=='adjustment'&&row.amount<0||sale!==!!row.items||sale&&saleTotal(row.items!,row.discountPaisa??0)!==row.amount||(row.walletReceipt?(row.type!=='recovery'||!!row.paymentAccount):!!row.paymentAccount!==['cash-sale','recovery'].includes(row.type))||row.type==='adjustment'&&!row.note.trim())throw Error('Check invoice amounts and accounts.');
  }
  if(second){
   if(first.type==='recovery'&&!third)validateSplitRecovery(first,second);
   else validateVisit(first,second,third);
  }
 }
 return data;
}
export function requestId(data:RequestBody){return data.kind==='ledger'?data.rows[0].id:data.id;}
export function projections(requests:Approval[],returns:Entry[]=[]){
 const transfers:Extract<RequestBody,{kind:'transfer'}>[]=[],financing=new Map<string,number>(),handovers=new Set<string>(),outgoing=new Map<string,number>();
 const cash=new Map<string,number>(),vendors=new Map<string,number>(),entries:Entry[]=[],expenses:Expense[]=[],stock=new Map<string,{pieces:number;office:number}>();
 function add(map:Map<string,number>,id:string,value:number){map.set(id,(map.get(id)??0)+value);}
 function inventory(id:string,pieces:number,office:number){const before=stock.get(id);stock.set(id,{pieces:(before?.pieces??0)+pieces,office:(before?.office??0)+office});}
 for(const {status,data:d,uid} of requests){
  if(status!=='pending'||!d)continue;
  switch(d.kind){
   case 'ledger':for(const row of d.rows){entries.push({...row,createdBy:uid,createdName:'Accountant',createdRole:'accountant',status:'pending'});if(row.paymentAccount)add(cash,row.paymentAccount,row.amount);}break;
   // Older receipt requests remain reviewable. Cash handovers now confirm
   // directly, so these requests must not duplicate their cash effect.
   case 'handover':break;
   case 'bank-payment':add(financing,d.financeId,-d.amount);add(cash,d.account,-d.amount);break;
   case 'transfer':transfers.push(d);add(cash,d.from,-d.amount);add(cash,d.to,d.amount);break;
   case 'deposit':case 'withdrawal':add(cash,d.account,d.kind==='deposit'?d.amount:-d.amount);break;
   case 'expense':expenses.push(expenseRow(d,uid));add(cash,d.account==='staff'?'staff:'+d.staffId:d.account,-d.amount);break;
   case 'adjustment':add(vendors,d.vendorId,d.amount);break;
   case 'move':inventory(d.productId,0,d.delta);break;
   case 'payment':case 'purchase':
    if(d.payment==='cash')add(cash,d.account,-d.amount);
    if(d.kind==='payment'||d.payment!=='cash')add(vendors,d.vendorId,d.kind==='payment'?-d.amount:d.amount);
    for(const line of d.items)inventory(line.productId,line.quantityPieces,line.stockLocation==='office'?line.quantityPieces:0);
  }
 }
 for(const row of returns){
  const info=row.returnInfo;
  if(row.status==='pending'&&info?.settlement==='refund'&&info.refundAccount)add(cash,info.refundAccount,-row.amount);
 }
 return {waiting:requests.filter(r=>r.status==='pending').length+returns.filter(r=>r.status==='pending').length,entries,expenses,cash,vendors,stock,handovers,outgoing,transfers,financing};
}
