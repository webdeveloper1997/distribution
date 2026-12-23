import {collection,getDocFromServer,getDocsFromServer,query,where,doc,runTransaction,serverTimestamp,increment,type Firestore} from './firestore';
import {validBusinessDate,type Handover} from './expenses';
import {money,type Entry} from './ledger';
import {decodeEntry} from './entry-document';
import {dsrStaffCash,assertDSRCashAmount} from './dsr-staff-cash';
import type {Expense} from './expenses';
import type {StaffTransfer} from './staff-transfers';
import {isStaffCash,isLegacyStaffCash} from './staff-cash-effects';
export {isStaffCash,staffReceiptEffect} from './staff-cash-effects';
type HandoverInput=Omit<Handover,'createdAt'>;
import type {DSRCashRequest} from './dsr-cash-requests';
type DayCashContext={expected:number;walletStamp:string;pending:boolean};
function walletStamp(data:Record<string,unknown>){return JSON.stringify([data.balance??0,data.pending??0,data.handoverReserved??0,data.operationId??null,data.operationKind??null,data.updatedBy??null,data.updatedAt??null]);}
export async function receiveDSRStaffCash(db:Firestore,uid:string,input:HandoverInput,request?:DSRCashRequest){
 // Read the wallet first: any collection, expense approval, handover or received
 // staff transfer during these day queries invalidates this snapshot in commit.
 const wallet=await getDocFromServer(doc(db,'staffCashAccounts',input.staffId));
 const [entries,expenses,handovers,transfers]=await Promise.all([
  getDocsFromServer(query(collection(db,'entries'),where('date','==',input.date),where('createdBy','==',input.staffId))),
  getDocsFromServer(query(collection(db,'expenses'),where('date','==',input.date),where('staffId','==',input.staffId),where('account','==','staff'),where('origin','==','dsr'))),
  getDocsFromServer(query(collection(db,'cashHandovers'),where('date','==',input.date),where('staffId','==',input.staffId))),
  getDocsFromServer(dsrTransferQuery(db,input.date))
 ]);
 if(wallet.metadata.hasPendingWrites||[entries,expenses,handovers,transfers].some(snapshot=>snapshot.metadata.hasPendingWrites))throw Error('Wait for queued changes to sync before receiving DSR cash.');
 const dayEntries=entries.docs.map(d=>decodeEntry(d.data(),d.id)),dayExpenses=expenses.docs.map(d=>({...d.data(),id:d.id}) as Expense);
 const state=dsrStaffCash(input.date,dayEntries,dayExpenses,handovers.docs.map(d=>({...d.data(),id:d.id}) as Handover),transfers.docs.map(d=>({...d.data(),id:d.id}) as StaffTransfer)).find(row=>row.id===input.staffId);
 return writeStaffCash(db,uid,input,{expected:state?.remaining??0,walletStamp:walletStamp(wallet.data()??{}),pending:dayEntries.some(e=>e.status==='pending'&&(isStaffCash(e)||isLegacyStaffCash(e)))||dayExpenses.some(e=>e.status==='pending')},request);
}
export async function receiveStaffCash(db:Firestore,uid:string,input:HandoverInput){return writeStaffCash(db,uid,input);}
async function writeStaffCash(db:Firestore,uid:string,input:HandoverInput,day?:DayCashContext,request?:DSRCashRequest){
 if(!validBusinessDate(input.date)||!input.staffId||!Number.isSafeInteger(input.amount)||input.amount<0||input.amount>10000000000||input.note.length>1000||input.amount===0&&!input.note.trim())throw Error('Enter the staff member, date and actual cash received.');
 const receiptNote=day?(input.note.trim()||'DSR cash for '+input.date+'.'):input.note;
 await runTransaction(db,async tx=>{const ref=doc(db,'cashHandovers',input.id),staffRef=doc(db,'staffCashAccounts',input.staffId),cashRef=doc(db,'cashAccounts','cash'),[existing,staff]=await Promise.all([tx.get(ref),tx.get(staffRef)]);if(existing.exists()){const old=existing.data()!;if(old.staffId===input.staffId&&old.amount===input.amount&&old.date===input.date&&old.note===receiptNote)return;throw Error('This handover reference was already used.');}
  if(request){
   const requested=doc(db,'dsrCashRequests',request.id),current=(await tx.get(requested)).data();
   if(input.id!=='dsr-cash-'+request.id&&(await tx.get(doc(db,'cashHandovers','dsr-cash-'+request.id))).exists())throw Error('This cash request already has a full receipt. Refresh Cash handovers.');
   if(!current||!['pending','not-received'].includes(current.status)||current.amount!==request.amount||(current.receivedAmount??0)!==(request.receivedAmount??0)||current.date!==input.date||current.staffId!==input.staffId||input.amount<=0||input.amount>current.amount-(current.receivedAmount??0))throw Error('This cash request has changed. Refresh Cash handovers.');
  }
  if(day){
   if(walletStamp(staff.data()??{})!==day.walletStamp)throw Error('Staff cash changed. Reopen this DSR cash step and try again.');
   if(day.pending)throw Error('Confirm this date’s cash entries and verify its expenses before receiving cash.');
   assertDSRCashAmount(input.amount,day.expected);
   const available=Math.max(0,(staff.data()?.balance??0)+(request?0:staff.data()?.pending??0)-(staff.data()?.handoverReserved??0));
   if(input.amount>available)throw Error('Only Rs '+money(available)+' is currently with this staff member. Check earlier handovers before receiving cash again.');
  }if((staff.data()?.handoverReserved??0)>0&&input.amount>(staff.data()?.balance??0)+(staff.data()?.pending??0)-(staff.data()?.handoverReserved??0))throw Error('Some cash is reserved for an unconfirmed staff handover. Resolve that handover first.');if(input.amount!==(day?.expected??staff.data()?.balance??0)&&!input.note.trim())throw Error('Explain the shortage or excess cash received.');
  if(request){const total=(request.receivedAmount??0)+input.amount;tx.update(doc(db,'dsrCashRequests',request.id),{receivedAmount:total,status:total===request.amount?'received':'pending',lastReceiptId:input.id,receivedBy:uid,receivedName:input.createdName,receivedAt:serverTimestamp()});}
  for(const [account,amount] of [[staffRef,-input.amount],[cashRef,input.amount]] as const)tx.set(account,{balance:increment(amount),pending:increment(0),operationKind:'handover',operationId:input.id,updatedBy:uid,updatedAt:serverTimestamp()},{merge:true});const {id:_,...data}=input;tx.set(ref,{...data,...(request?{dsrRequestId:request.id}:{}),note:receiptNote,createdBy:uid,createdAt:serverTimestamp()});tx.set(doc(db,'cashMovements','handover-'+input.id),{kind:'staff-handover',account:'cash',amount:input.amount,note:input.staffName+(receiptNote?' · '+receiptNote:''),date:input.date,createdBy:uid,createdAt:serverTimestamp(),handoverId:input.id});
 });
}
import {dsrTransferQuery} from './dsr-transfer-query';
