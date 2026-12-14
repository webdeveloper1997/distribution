import {validBusinessDate} from './expenses';
import {accountIds} from './retailer-merge';
import type {Entry,Retailer} from './ledger';

export function statementBalanceType(balance:number,kind?:Statement['kind']){return balance>0?(kind==='Bank'?'Available':'Receivable'):balance<0?(kind==='Bank'?'Overdrawn':'Payable'):'Settled';}
export type StatementRow={date:string;description:string;reference:string;debit:number;credit:number;balance:number};
export type Statement={includesPending?:boolean;name:string;kind:'Customer'|'Retailer'|'Vendor'|'Bank';from:string;to:string;opening:number;closing:number;rows:StatementRow[]};
type Movement=Omit<StatementRow,'balance'>&{order:string;opening?:boolean};
export type Archive={id:string;retailerIds:string[];transactions:{date:string;row:number;type:string;reference:string;debit:number;credit:number;balance:number}[]};
export type VendorRow={id:string;vendorId:string;date:string;kind:string;number?:string;amount:number;payment?:string;createdAt?:{seconds?:number;nanoseconds?:number}|string};

function movement(date:string,order:string,description:string,reference:string,delta:number,paid=0):Movement{
 return {date,order,description,reference,debit:Math.max(0,delta)+paid,credit:Math.max(0,-delta)+paid};
}
export function buildStatement(name:string,kind:Statement['kind'],from:string,to:string,movements:Movement[]):Statement{
 if(!validBusinessDate(from)||!validBusinessDate(to)||from>to)throw Error('Choose a valid date range ending today or earlier.');
 const rows:StatementRow[]=[];let opening=0,balance=0;
 for(const m of movements.sort((a,b)=>a.date.localeCompare(b.date)||Number(!!b.opening)-Number(!!a.opening)||a.order.localeCompare(b.order))){
  if(m.date>to)break;
  if(!Number.isSafeInteger(m.debit)||!Number.isSafeInteger(m.credit))throw Error('A ledger entry has an invalid amount.');
  balance+=m.debit-m.credit;
  if(!Number.isSafeInteger(balance))throw Error('Ledger balance exceeds the supported range.');
  if(m.date<from||m.date===from&&m.opening){opening=balance;continue;}
  rows.push({date:m.date,description:m.description,reference:m.reference,debit:m.debit,credit:m.credit,balance});
 }
 return {name,kind,from,to,opening,closing:balance,rows};
}
export function salesStatement(account:Retailer,directory:ReadonlyMap<string,Retailer>,entries:Entry[],from:string,to:string,archives:Archive[]=[]){
 const ids=accountIds(account,directory),moves:Movement[]=[],archiveNet=new Map<string,number>();
 for(const a of new Map(archives.map(a=>[a.id,a])).values()){
  const owners=a.retailerIds.filter(id=>ids.has(id));if(!owners.length)continue;
  const owner=owners[0],leaf=directory.get(owner)??account;
  const tx=a.transactions.filter(t=>t.date<leaf.asOf).sort((l,r)=>l.date.localeCompare(r.date)||l.row-r.row);
  if(!tx.length)continue;
  const first=tx[0],carry=first.balance-first.debit+first.credit;
  if(carry)moves.push({...movement(first.date,'','Balance brought forward','',carry),opening:true});
  let n=carry;for(const t of tx){moves.push({date:t.date,order:a.id+'-'+String(t.row).padStart(10,'0'),description:t.type,reference:t.reference,debit:t.debit,credit:t.credit});n+=t.debit-t.credit;}
  archiveNet.set(owner,(archiveNet.get(owner)??0)+n);
 }
 for(const id of ids){const r=directory.get(id)??account;if(r.mergeSourceIds?.length)continue;
  const amount=r.opening.reduce((sum,n)=>sum+n,0)-(archiveNet.get(id)??0);
  if(amount)moves.push({...movement(r.asOf,'','Opening balance',ids.size>1?r.name:'',amount),opening:true});
 }
 for(const e of entries){
  if(!ids.has(e.retailerId)||e.status==='cancelled')continue;
  let delta=0,paid=0,label:string;
  switch(e.type){
   case 'sale': label='Credit sale';delta=e.amount;break;
   case 'cash-sale':label='Paid sale';paid=e.amount;break;
   case 'recovery':label='Recovery';delta=-e.amount;break;
   case 'adjustment':label=e.offsetId?'Linked account offset':'Balance adjustment';delta=e.amount;break;
   case 'sale-return':label=e.returnInfo?.settlement==='refund'?'Return · refunded':'Return · account credit';if(e.returnInfo?.settlement==='refund')paid=e.amount;else if(e.returnInfo?.settlement==='credit')delta=-e.amount;else throw Error('A return is missing its settlement method.');break;
   default:continue;
  }
  moves.push(movement(e.date,e.createdAt+'-'+e.id,label,e.number??'',delta,paid));
 }
 return buildStatement(account.name,account.accountType==='customer'?'Customer':'Retailer',from,to,moves);
}
export function vendorStatement(vendor:{id:string;name:string;balancePaisa:number;openingBalancePaisa?:number;openingDate?:string},entries:VendorRow[],from:string,to:string){
 const moves:Movement[]=[];
 for(const e of entries){if(e.vendorId!==vendor.id)continue;
  const stamp=typeof e.createdAt==='string'?e.createdAt:String(e.createdAt?.seconds??0).padStart(12,'0')+String(e.createdAt?.nanoseconds??0).padStart(9,'0');
  const make=(label:string,delta:number,paid=0)=>movement(e.date,stamp+'-'+e.id,label,e.number??'',delta,paid);
  switch(e.kind){
   case 'opening':moves.push({...make('Opening balance',-(vendor.openingBalancePaisa??e.amount)),opening:true});break;
   case 'payment':moves.push(make('Vendor payment',e.amount));break;
   case 'purchase':moves.push(e.payment==='cash'?make('Paid purchase',0,e.amount):make(e.payment==='advance'?'Purchase using advance':'Credit purchase',-e.amount));break;
   case 'adjustment':moves.push(make('Balance adjustment',-e.amount));break;
   case 'offset':case 'reclassification':moves.push(make(e.kind==='offset'?'Linked account offset':'Account reclassification',-e.amount));break;
   default:throw Error('This vendor ledger contains an unsupported transaction. Please review it before sharing.');
  }
 }
 if(vendor.openingBalancePaisa&&vendor.openingDate&&!moves.some(m=>m.opening))moves.push({...movement(vendor.openingDate,'','Opening balance','',-vendor.openingBalancePaisa),opening:true});
 if(moves.reduce((n,m)=>n+m.debit-m.credit,0)!==-vendor.balancePaisa)throw Error('The vendor history and balance do not reconcile. Refresh the account before sharing.');
 return buildStatement(vendor.name,'Vendor',from,to,moves);
}
