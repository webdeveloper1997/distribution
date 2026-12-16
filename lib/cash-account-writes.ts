import {postTransaction} from './post-transaction';
import {validBusinessDate} from './expenses';
import {isStaffCash,staffReceiptEffect} from './staff-cash-effects';
import {hasAdminPermissions} from './account-access';
import {doc,increment,runTransaction,serverTimestamp,type Firestore,type DocumentReference,type DocumentData,type SetOptions} from './firestore';
import {receiptDeltas,receiptEffect,validateTransfer,cashAccountId,type CashAccountId} from './cash-accounts';
import {today,type Entry} from './ledger';
export function appendReceiptAccounts(writer:{set:(ref:DocumentReference,data:DocumentData,options:SetOptions)=>unknown},database:Firestore,before:Entry|null,after:Entry,uid:string){
 for(const id of new Set([before,after].filter(isStaffCash).map(entry=>entry!.createdBy!))){const old=staffReceiptEffect(before,id),next=staffReceiptEffect(after,id);writer.set(doc(database,'staffCashAccounts',id),{balance:increment(next.balance-old.balance),pending:increment(next.pending-old.pending),operationKind:'entry',operationId:after.id,updatedBy:uid,updatedAt:serverTimestamp()},{merge:true});}
 for(const delta of receiptDeltas(before,after))writer.set(doc(database,'cashAccounts',delta.id),{balance:increment(delta.balance),pending:increment(delta.pending),operationKind:'entry',operationId:after.id,updatedBy:uid,updatedAt:serverTimestamp()},{merge:true});
}
export async function transferCash(database:Firestore,uid:string,input:{id:string;from:CashAccountId;to:CashAccountId;amount:number;note:string;date?:string},outer?:import('./firestore').Transaction){
 const date=input.date??today();if(!validBusinessDate(date))throw Error('Choose a valid transfer date, no later than today.');
 if(input.note.length>1000)throw Error('Use a note with up to 1,000 characters.');
 await postTransaction(outer,database,async tx=>{
  const from=doc(database,'cashAccounts',input.from),to=doc(database,'cashAccounts',input.to),movement=doc(database,'cashMovements',input.id);
  const [profile,source,destination,existing]=await Promise.all([tx.get(doc(database,'users',uid)),tx.get(from),tx.get(to),tx.get(movement)]);
  if(profile.data()?.active!==true||!hasAdminPermissions(profile.data()?.role))throw Error('Only admins can transfer money.');
  if(existing.exists())throw Error('This transfer is already recorded. Refresh the accounts.');
  validateTransfer(input.from,input.to,input.amount,source.data()?.balance??0);
  for(const [ref,delta] of [[from,-input.amount],[to,input.amount]] as const)tx.set(ref,{balance:increment(delta),pending:increment(0),operationKind:'transfer',operationId:input.id,updatedBy:uid,updatedAt:serverTimestamp()},{merge:true});
  tx.set(movement,{kind:'transfer',from:input.from,to:input.to,amount:input.amount,note:input.note.trim(),date,createdBy:uid,createdAt:serverTimestamp()});
 });
}
export async function setOpeningCash(database:Firestore,uid:string,input:{id:string;account:CashAccountId;amount:number}){
 if(!cashAccountId(input.account)||!Number.isSafeInteger(input.amount)||input.amount<0||input.amount>10000000000)throw Error('Enter a valid opening balance.');
 await runTransaction(database,async tx=>{
  const ref=doc(database,'cashAccounts',input.account),movement=doc(database,'cashMovements',input.id);
  const [profile,account,existing]=await Promise.all([tx.get(doc(database,'users',uid)),tx.get(ref),tx.get(movement)]);
  if(profile.data()?.active!==true||!hasAdminPermissions(profile.data()?.role))throw Error('Only admins can set opening balances.');
  if(account.data()?.openingSet||existing.exists())throw Error('This opening balance has already been recorded.');
  tx.set(ref,{balance:increment(input.amount),pending:increment(0),openingSet:true,operationKind:'opening',operationId:input.id,updatedBy:uid,updatedAt:serverTimestamp()},{merge:true});
  tx.set(movement,{kind:'opening',account:input.account,amount:input.amount,note:'Opening balance',date:today(),createdBy:uid,createdAt:serverTimestamp()});
 });
}

// A cash sale and recovery may use the same account: one aggregated transform
// prevents one write from overwriting the other and lets rules verify both.
export function appendVisitAccounts(writer:Parameters<typeof appendReceiptAccounts>[0],database:Firestore,sale:Entry,recovery:Entry,uid:string,online?:Entry){
 if(online&&sale.type==='cash-sale'&&sale.paymentAccount===online.paymentAccount){const id=online.paymentAccount!,a=receiptEffect(sale,id),b=receiptEffect(online,id);writer.set(doc(database,'cashAccounts',id),{balance:increment(a.balance+b.balance),pending:increment(a.pending+b.pending),operationKind:'split-visit',operationId:sale.id,updatedBy:uid,updatedAt:serverTimestamp()},{merge:true});appendReceiptAccounts(writer,database,null,recovery,uid);return;}
 if(online)appendReceiptAccounts(writer,database,null,online,uid);
 if(isStaffCash(sale)&&isStaffCash(recovery)){const id=sale.createdBy!,a=staffReceiptEffect(sale,id),b=staffReceiptEffect(recovery,id);writer.set(doc(database,'staffCashAccounts',id),{balance:increment(a.balance+b.balance),pending:increment(a.pending+b.pending),operationKind:'visit',operationId:sale.id,updatedBy:uid,updatedAt:serverTimestamp()},{merge:true});}
 else if(sale.type==='cash-sale'&&sale.paymentAccount===recovery.paymentAccount&&!isStaffCash(sale)&&!isStaffCash(recovery)){
  const id=recovery.paymentAccount!,a=receiptEffect(sale,id),b=receiptEffect(recovery,id);
  writer.set(doc(database,'cashAccounts',id),{balance:increment(a.balance+b.balance),pending:increment(a.pending+b.pending),operationKind:'visit',operationId:sale.id,updatedBy:uid,updatedAt:serverTimestamp()},{merge:true});
 }else{appendReceiptAccounts(writer,database,null,sale,uid);appendReceiptAccounts(writer,database,null,recovery,uid);}
}

export async function recordDirectCash(database:Firestore,uid:string,input:{id:string;account:CashAccountId;kind:'deposit'|'withdrawal';amount:number;date:string;note:string},outer?:import('./firestore').Transaction){
 if(!cashAccountId(input.account)||!['deposit','withdrawal'].includes(input.kind)||!Number.isSafeInteger(input.amount)||input.amount<1||input.amount>10000000000||!validBusinessDate(input.date)||input.note.length>1000)throw Error('Check the account, date and amount.');
 await postTransaction(outer,database,async tx=>{
  const ref=doc(database,'cashAccounts',input.account),movement=doc(database,'cashMovements',input.id);
  const [profile,account,existing]=await Promise.all([tx.get(doc(database,'users',uid)),tx.get(ref),tx.get(movement)]);
  if(profile.data()?.active!==true||!hasAdminPermissions(profile.data()?.role))throw Error('Only admin and accountant can add or withdraw money.');
  if(existing.exists()){const old=existing.data()!;if(old.kind===input.kind&&old.account===input.account&&old.amount===input.amount&&old.date===input.date&&old.note===input.note.trim()&&old.createdBy===uid)return;throw Error('This reference is already used.');}
  if(input.kind==='withdrawal'&&(account.data()?.balance??0)<input.amount)throw Error('This account has insufficient confirmed funds.');
  tx.set(ref,{balance:increment(input.kind==='withdrawal'?-input.amount:input.amount),pending:increment(0),operationKind:'direct',operationId:input.id,updatedBy:uid,updatedAt:serverTimestamp()},{merge:true});
  tx.set(movement,{kind:input.kind,account:input.account,amount:input.amount,date:input.date,note:input.note.trim(),createdBy:uid,createdAt:serverTimestamp()});
 });
}
