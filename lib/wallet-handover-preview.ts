import type {StaffTransfer} from './staff-transfers';

// This projection is display-only. A pending handover cannot fund a deposit.
export function previewIncomingHandovers(rows:StaffTransfer[],uid:string,sampleRecipient=''){
 let cash=0,wallet=0,count=0;
 for(const row of rows){
  if(row.status!=='pending'||row.recipientKind!=='staff'||(row.recipientId!==uid&&row.recipientId!==sampleRecipient))continue;
  const digital=row.walletAmount??0;
  cash+=row.amount-digital;
  wallet+=digital;
  count++;
  // Test previews share one sign-in. The synthetic sender's money is already
  // in the displayed cash balance, so project the debit as well as the receipt.
  if(sampleRecipient&&row.recipientId===sampleRecipient&&row.senderId===uid)cash-=row.amount;
 }
 return {cash,wallet,count};
}
