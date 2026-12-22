import {isLegacyStaffCash,isStaffCash} from './staff-cash-effects';
import {dsrExpenses,type Expense,type Handover} from './expenses';
import {money,type Entry} from './ledger';
import type {StaffTransfer} from './staff-transfers';
import {handoverDate} from './handover-order';
export type DSRCashState={id:string;collected:number;incoming:number;outgoing:number;expenses:number;received:number;remaining:number;needsHandover:boolean;transfers:StaffTransfer[]};
// Business-date reconciliation, independent of today's all-date wallet. A staff
// transfer changes custody; only a company receipt counts as Cash in hand.
export function dsrStaffCash(date:string,entries:Entry[],expenses:Expense[],handovers:Handover[],transfers:StaffTransfer[]){
 const result=new Map<string,DSRCashState>();
 function person(id:string){let row=result.get(id);if(!row){row={id,collected:0,incoming:0,outgoing:0,expenses:0,received:0,remaining:0,needsHandover:false,transfers:[]};result.set(id,row);}return row;}
 for(const entry of entries)if(entry.date===date&&entry.status!=='cancelled'&&(isStaffCash(entry)||isLegacyStaffCash(entry))&&entry.createdBy)person(entry.createdBy).collected+=entry.amount;
 for(const expense of dsrExpenses(expenses))if(expense.date===date&&expense.status!=='cancelled'&&expense.account==='staff')person(expense.staffId).expenses+=expense.amount;
 for(const handover of handovers)if(handover.date===date)person(handover.staffId).received+=handover.amount;
 for(const transfer of transfers)if(transfer.status==='received'){
  const acceptanceDate=handoverDate(transfer.receivedAt)||transfer.date;
  if(transfer.date===date){const sender=person(transfer.senderId);sender.transfers.push(transfer);if(transfer.recipientKind==='staff')sender.outgoing+=transfer.amount;}
  // Imran's company receipts already have a matching cashHandovers posting.
  if(transfer.recipientKind==='staff'&&acceptanceDate===date){const recipient=person(transfer.recipientId);recipient.incoming+=transfer.amount-(transfer.walletAmount??0);recipient.transfers.push(transfer);}
 }
 for(const row of result.values()){
  row.remaining=row.collected+row.incoming-row.outgoing-row.expenses-row.received;
  row.needsHandover=row.remaining>0&&(!handovers.some(h=>h.date===date&&h.staffId===row.id)||entries.some(e=>e.date===date&&e.createdBy===row.id&&e.status==='pending'&&(isStaffCash(e)||isLegacyStaffCash(e))));
 }
 return [...result.values()];
}

export function assertDSRCashAmount(amount:number,remaining:number){
 const maximum=Math.max(0,remaining);
 if(amount>maximum)throw Error('Only Rs '+money(maximum)+' belongs to this DSR date. Receive cash from other dates on their own DSR.');
}
