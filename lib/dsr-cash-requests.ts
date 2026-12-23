import {doc,runTransaction,serverTimestamp,type Firestore} from './firestore';
import type {StaffTransfer} from './staff-transfers';
import {receiveDSRStaffCash} from './staff-cash';
import {recorderName} from './document-numbers';
import type {AccountProfile} from './account-access';
import type {DSRCashState} from './dsr-staff-cash';

export type DSRCashRequest={
 id:string;date:string;staffId:string;staffName:string;amount:number;reportVersion:number;
 status:'pending'|'not-received'|'received'|'superseded'|'forwarded';approvedBy:string;approvedName:string;approvedAt:unknown;
 forwardedTransferId?:string;forwardedBy?:string;forwardedAt?:unknown;
 declinedBy?:string;declinedName?:string;declinedAt?:unknown;receivedBy?:string;receivedName?:string;receivedAt?:unknown;
};
export type VerifiedDSRCash={staffId:string;staffName:string;amount:number};
export function cashToVerify(states:DSRCashState[]){
 return states.filter(row=>row.remaining>0).map(row=>({staffId:row.id,amount:row.remaining})).sort((a,b)=>a.staffId.localeCompare(b.staffId));
}
export function dsrCashReceiptId(request:DSRCashRequest){return 'dsr-cash-'+request.id;}
// Status reconciliation only. Never posts a company receipt or changes money.
export async function closeForwardedCashRequest(db:Firestore,uid:string,request:DSRCashRequest,transfer:StaffTransfer){
 return runTransaction(db,async tx=>{
  const ref=doc(db,'dsrCashRequests',request.id);
  const [snap,wallet,proof,receipt]=await Promise.all([tx.get(ref),tx.get(doc(db,'staffCashAccounts',request.staffId)),tx.get(doc(db,'staffCashTransfers',transfer.id)),tx.get(doc(db,'cashHandovers',dsrCashReceiptId(request)))]);
  const row=snap.data(),cash=wallet.data(),handover=proof.data();
  if(!row||!['pending','not-received'].includes(row.status))return;
  if(!cash||cash.balance!==0||cash.pending!==0||(cash.handoverReserved??0)!==0||receipt.exists()||handover?.status!=='received'||handover.senderId!==row.staffId||handover.recipientKind!=='staff')return;
  tx.update(ref,{status:'forwarded',forwardedTransferId:transfer.id,forwardedBy:uid,forwardedAt:serverTimestamp()});
 });
}
export async function answerDSRCash(db:Firestore,profile:AccountProfile,request:DSRCashRequest,received:boolean){
 if(received){
  await receiveDSRStaffCash(db,profile.uid,{id:dsrCashReceiptId(request),date:request.date,staffId:request.staffId,staffName:request.staffName,amount:request.amount,note:'Verified on DSR · '+request.date,createdBy:profile.uid,createdName:recorderName(profile)},request);
 }
 return runTransaction(db,async tx=>{
  const ref=doc(db,'dsrCashRequests',request.id),receiptRef=doc(db,'cashHandovers',dsrCashReceiptId(request));
  const [requestSnapshot,receiptSnapshot]=await Promise.all([tx.get(ref),tx.get(receiptRef)]);
  const current=requestSnapshot.data(),receipt=receiptSnapshot.data();
  if(current?.status==='received')return 'received' as const;
  if(!current||!['pending','not-received'].includes(current.status)||current.amount!==request.amount)throw Error('This cash request has changed. Refresh Cash handovers.');
  // The immutable cash receipt is the source of truth if acknowledgement was
  // interrupted. Preserve the original receiver even when another user retries.
  if(receipt){
   tx.update(ref,{status:'received',receivedBy:receipt.createdBy,receivedName:receipt.createdName,receivedAt:receipt.createdAt});
   return 'received' as const;
  }else if(received){
   throw Error('Could not verify the saved receipt. Retry this request.');
  }else if(current.status==='pending'){
   tx.update(ref,{status:'not-received',declinedBy:profile.uid,declinedName:recorderName(profile),declinedAt:serverTimestamp()});
  }
  return 'not-received' as const;
 });
}
