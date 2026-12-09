import {doc,runTransaction,serverTimestamp,increment,type Firestore} from './firestore';
import {validBusinessDate,type Handover} from './expenses';
import type {Entry} from './ledger';
export {isStaffCash,staffReceiptEffect} from './staff-cash-effects';
export async function receiveStaffCash(db:Firestore,uid:string,input:Omit<Handover,'createdAt'>){
 if(!validBusinessDate(input.date)||!input.staffId||!Number.isSafeInteger(input.amount)||input.amount<0||input.amount>10000000000||input.note.length>1000||input.amount===0&&!input.note.trim())throw Error('Enter the staff member, date and actual cash received.');
 await runTransaction(db,async tx=>{const ref=doc(db,'cashHandovers',input.id),staffRef=doc(db,'staffCashAccounts',input.staffId),cashRef=doc(db,'cashAccounts','cash'),[existing,staff]=await Promise.all([tx.get(ref),tx.get(staffRef)]);if(existing.exists()){const old=existing.data()!;if(old.staffId===input.staffId&&old.amount===input.amount&&old.date===input.date&&old.note===input.note)return;throw Error('This handover reference was already used.');}if(input.amount!==(staff.data()?.balance??0)&&!input.note.trim())throw Error('Explain the shortage or excess cash received.');
  for(const [account,amount] of [[staffRef,-input.amount],[cashRef,input.amount]] as const)tx.set(account,{balance:increment(amount),pending:increment(0),operationKind:'handover',operationId:input.id,updatedBy:uid,updatedAt:serverTimestamp()},{merge:true});const {id:_,...data}=input;tx.set(ref,{...data,createdBy:uid,createdAt:serverTimestamp()});tx.set(doc(db,'cashMovements','handover-'+input.id),{kind:'staff-handover',account:'cash',amount:input.amount,note:input.staffName+(input.note?' · '+input.note:''),date:input.date,createdBy:uid,createdAt:serverTimestamp(),handoverId:input.id});
 });
}
