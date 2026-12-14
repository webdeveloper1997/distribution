import {buildStatement,type Statement} from './account-statement';
import {cashAccountName,receiptEffect,type CashAccountId,type CashMovement} from './cash-accounts';
import {cashHistoryEvents,cashMovementEffect} from './cash-history';
import type {Entry,Retailer} from './ledger';

export function bankStatement(id:CashAccountId,current:{balance:number;pending:number},movements:CashMovement[],entries:Entry[],directory:ReadonlyMap<string,Retailer>,from:string,to:string):Statement{
 const events=cashHistoryEvents(id,[...new Map(movements.map(m=>[m.id,m])).values()],[...new Map(entries.map(e=>[e.id,e])).values()],false);
 let total=0,confirmed=0,pending=0;
 const rows=events.flatMap(event=>{
  const receipt=event.receipt,movement=event.movement;
  if(receipt?.status==='cancelled')return [];
  const effect=receipt?receiptEffect(receipt,id):null,delta=effect?effect.balance+effect.pending:cashMovementEffect(id,movement!);
  total+=delta;confirmed+=effect?effect.balance:delta;pending+=effect?.pending??0;
  const description=receipt?(receipt.type==='recovery'?'Recovery':'Cash sale')+(receipt.status==='pending'?' · Pending':'')+' · '+(directory.get(receipt.retailerId)?.name??'Account'):
   movement!.kind==='opening'?'Opening balance':
   movement!.kind==='deposit'?'Money added':
   movement!.kind==='withdrawal'?'Money withdrawn':
   movement!.kind==='expense'?(delta<0?'Expense':'Expense refund'):
   movement!.kind==='finance'?(delta<0?'Financing payment':'Financing received'):
   movement!.kind==='vendor-payment'?'Vendor payment':
   movement!.kind==='sale-return'?'Sale return refund':
   movement!.kind==='staff-handover'?'Staff cash received':
   movement!.kind==='staff-transfer'?(delta<0?'Cash handover correction':'Cash received from staff'):
   delta<0?'Transfer to '+cashAccountName(movement!.to):'Transfer from '+cashAccountName(movement!.from);
  const record=receipt??movement!;
  return [{date:record.date,order:String(event.time).padStart(16,'0')+'\0'+event.key,description:description+(movement?.note&&movement.kind!=='opening'?' · '+movement.note:''),reference:receipt?.number??record.id,debit:Math.max(0,delta),credit:Math.max(0,-delta),...(movement?.kind==='opening'?{opening:true}:{})}];
 });
 if(!Number.isSafeInteger(total)||confirmed!==current.balance||pending!==current.pending)throw Error('The account history and balance do not reconcile. Refresh the account before sharing.');
 return {...buildStatement(cashAccountName(id),'Bank',from,to,rows),includesPending:events.some(event=>event.receipt?.status==='pending'&&event.receipt.date<=to)};
}
