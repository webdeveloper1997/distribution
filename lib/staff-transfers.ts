import {validBusinessDate} from './expenses';
export type StaffTransfer={
 id:string;senderId:string;senderName:string;recipientId:string;recipientName:string;recipientKind:'staff'|'cash';
 walletAmount?:number;walletDeposit?:'muhammad-easypaisa'|'col-abdul-waheed-easypaisa'|'albaraka-ct'|'albaraka-2';walletDepositAt?:unknown;walletRequestedAccount?:StaffTransfer['walletDeposit'];walletRequestedAt?:unknown;
 amount:number;date:string;note:string;status:'pending'|'received'|'cancelled';version:number;
 createdBy:string;createdAt:unknown;updatedBy:string;updatedAt:unknown;lastEventId:string;lastActorName:string;lastReason:string;
 receivedBy?:string;receivedName?:string;receivedAt?:unknown;receivedAmount?:number;
};
export type TransferInput=Pick<StaffTransfer,'recipientId'|'recipientName'|'recipientKind'|'amount'|'date'|'note'|'walletAmount'>;
export function cashTransferRecipient(role:string,name:string){
 return role==='salesman'&&['tajammul','test salesperson'].includes(name.trim().toLowerCase())||role==='accountant'&&['imran','test accountant'].includes(name.trim().toLowerCase());
}
export function validateTransferInput(input:TransferInput){
 if(!input.recipientId||input.recipientId.includes('/')||!input.recipientName.trim()||input.recipientName.length>200||!['staff','cash'].includes(input.recipientKind))throw Error('Choose who will receive the cash.');
 if(!Number.isSafeInteger(input.amount)||input.amount<1||input.amount>10000000000)throw Error('Enter a positive cash amount.');
 const wallet=input.walletAmount??0;
 if(!Number.isSafeInteger(wallet)||wallet<0||wallet>input.amount||(wallet>0&&input.recipientKind!=='staff'))throw Error('The wallet portion must be within the handover total and sent to a staff recipient.');
 if(!validBusinessDate(input.date)||input.date<'2026-11-28')throw Error('Choose a valid handover date.');
 if(input.note.length>500)throw Error('Keep the note within 500 characters.');
}
export function transferCashValue(row:StaffTransfer|null){return row?.status==='received'&&row.recipientKind==='cash'?row.amount:0;}
export function transferWalletEffect(row:StaffTransfer|null,uid:string){
 if(!row)return {balance:0,reserved:0};
 return {balance:row.status==='received'?(uid===row.senderId?-row.amount:row.recipientKind==='staff'&&uid===row.recipientId?row.amount-(row.walletAmount??0):0):0,reserved:row.status==='pending'&&uid===row.senderId?row.amount:0};
}
export function transferWalletDelta(before:StaffTransfer|null,after:StaffTransfer,uid:string){
 const a=transferWalletEffect(before,uid),b=transferWalletEffect(after,uid);
 return {balance:b.balance-a.balance,reserved:b.reserved-a.reserved};
}
export function transferCashLegs(before:StaffTransfer|null,after:StaffTransfer){
 const old=transferCashValue(before),next=transferCashValue(after);
 if(old===next&&before?.date===after.date)return [];
 return [...(old?[{leg:'before' as const,amount:-old,date:before!.date}]:[]),...(next?[{leg:'after' as const,amount:next,date:after.date}]:[])];
}
