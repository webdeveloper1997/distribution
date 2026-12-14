import {doc,runTransaction,serverTimestamp,waitForPendingWrites,type Firestore} from './firestore';
import {validBusinessDate,dsrExpenses,type Expense} from './expenses';
import {changeStamp,entryContent} from './settlement';
import type {Entry} from './ledger';
import type {AccountProfile} from './account-access';

export type DSRDayClose={date:string;staffId:string;staffName:string;signature:string;closedAt:unknown;version:number};
export function canCloseDSR(profile:Pick<AccountProfile,'name'|'role'>){
 return profile.role==='salesman'&&['Tajammul','Test Salesperson'].includes(profile.name);
}
export function dayCloseSignature(date:string,uid:string,entries:Entry[],expenses:Expense[]){
 const sales=entries.filter(e=>e.date===date&&e.createdBy===uid&&e.status!=='cancelled')
  .map(e=>entryContent({...e,cashCustody:undefined})).sort();
 const costs=dsrExpenses(expenses).filter(e=>e.date===date&&e.staffId===uid&&e.status!=='cancelled')
  .map(e=>JSON.stringify([e.id,e.amount,e.categoryId,e.categoryName,e.description,e.account])).sort();
 return changeStamp(JSON.stringify([sales,costs]));
}
export async function closeStaffDay(db:Firestore,profile:AccountProfile,date:string,signature:string){
 if(!canCloseDSR(profile)||!validBusinessDate(date))throw Error('Choose a valid date for your DSR.');
 await waitForPendingWrites(db);
 await runTransaction(db,async tx=>{
  const ref=doc(db,'dsrDayClosures',date),current=(await tx.get(ref)).data() as DSRDayClose|undefined;
  if(current?.staffId===profile.uid&&current.signature===signature)return;
  tx.set(ref,{date,staffId:profile.uid,staffName:profile.name,signature,closedAt:serverTimestamp(),version:(current?.version??0)+1});
 });
}
