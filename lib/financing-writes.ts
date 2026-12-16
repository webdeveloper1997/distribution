import {postTransaction} from './post-transaction';
import {doc,runTransaction,serverTimestamp,increment,type Firestore} from './firestore';
import {hasAdminPermissions} from './account-access';
import {cashAccountId,type CashAccountId} from './cash-accounts';
import {validateFinance,financePayment,type FinanceAccount} from './financing';
import {today} from './ledger';
async function manager(tx:any,db:Firestore,uid:string){const profile=await tx.get(doc(db,'users',uid));if(!profile.data()?.active||!hasAdminPermissions(profile.data()?.role))throw Error('Only admin and accountant can manage financing.');}
export async function createFinance(db:Firestore,uid:string,input:FinanceAccount,receiveInto:CashAccountId|''){
 validateFinance(input);if(receiveInto&&(!cashAccountId(receiveInto)||input.direction!=='payable'))throw Error('Choose the account receiving the new borrowing.');
 const entryId='0000000000000-opening-'+input.id;
 await runTransaction(db,async tx=>{await manager(tx,db,uid);const ref=doc(db,'financeAccounts',input.id),existing=await tx.get(ref),entry=await tx.get(doc(db,'financeEntries',entryId));if(existing.exists()||entry.exists())throw Error('This arrangement is already recorded.');if(receiveInto)await tx.get(doc(db,'cashAccounts',receiveInto));
  const {id:_,...fields}=input;tx.set(ref,{...fields,paidPaisa:0,outstandingPaisa:input.totalDuePaisa,version:1,lastEntryId:entryId,createdBy:uid,createdAt:serverTimestamp(),updatedBy:uid,updatedAt:serverTimestamp()});
  tx.set(doc(db,'financeEntries',entryId),{financeId:input.id,kind:receiveInto?'funding':'opening',date:input.issueDate||today(),amount:receiveInto?input.principalPaisa:input.totalDuePaisa,account:receiveInto,balanceAfter:input.totalDuePaisa,note:receiveInto?'New funds received':'Brought-forward balance; no cash movement',createdBy:uid,createdAt:serverTimestamp()});
  if(receiveInto)postCash(tx,db,uid,entryId,input.id,input.principalPaisa,receiveInto,input.issueDate||today(),input.group==='family'?'Financing received':'Financing received · '+input.name);
 });
}
function postCash(tx:any,db:Firestore,uid:string,id:string,financeId:string,delta:number,account:CashAccountId,date:string,note:string){tx.set(doc(db,'cashAccounts',account),{balance:increment(delta),pending:increment(0),operationKind:'finance',operationId:id,updatedBy:uid,updatedAt:serverTimestamp()},{merge:true});tx.set(doc(db,'cashMovements',id),{kind:'finance',financeId,account,amount:Math.abs(delta),direction:delta<0?'out':'in',date,note,createdBy:uid,createdAt:serverTimestamp()});}
export async function payFinance(db:Firestore,uid:string,expected:FinanceAccount,input:{id:string;amount:number;increase?:boolean;account:CashAccountId|'';date:string;note:string},outer?:import('./firestore').Transaction){
 if(input.note.length>1000)throw Error('Use a note of up to 1,000 characters.');
 await postTransaction(outer,db,async tx=>{await manager(tx,db,uid);const ref=doc(db,'financeAccounts',expected.id),snapshot=await tx.get(ref),payment=await tx.get(doc(db,'financeEntries',input.id));
  if(payment.exists()){const old=payment.data()!;if(old.kind===(input.increase?'increase':expected.direction==='payable'?'payment':'collection')&&old.financeId===expected.id&&old.amount===input.amount&&old.account===input.account&&old.date===input.date&&old.note===input.note)return;throw Error('This payment reference was already used.');}
  if(!snapshot.exists()||snapshot.data()!.version!==expected.version)throw Error('This balance changed. Reopen the account before recording payment.');const current={...snapshot.data(),id:expected.id} as FinanceAccount,result=financePayment(current,input.amount,input.account,input.date,input.increase);
  const cash=input.account?await tx.get(doc(db,'cashAccounts',input.account)):null;
  if(result.delta<0&&(cash?.data()?.balance??0)<input.amount)throw Error('The paying account has insufficient confirmed funds.');
  tx.update(ref,{...(result.kind==='increase'?{principalPaisa:result.principalPaisa,totalDuePaisa:result.totalDuePaisa}:{}),outstandingPaisa:result.outstandingPaisa,paidPaisa:result.paidPaisa,version:current.version+1,lastEntryId:input.id,updatedBy:uid,updatedAt:serverTimestamp()});tx.set(doc(db,'financeEntries',input.id),{financeId:current.id,kind:result.kind,date:input.date,amount:input.amount,account:input.account,balanceAfter:result.outstandingPaisa,note:input.note,createdBy:uid,createdAt:serverTimestamp()});
  if(input.account)postCash(tx,db,uid,input.id,current.id,result.delta,input.account,input.date,current.group==='family'?'Financing '+result.kind:(current.group==='bank'?'Albaraka financing '+current.reference+' · ':result.delta<0?'Payment to ':'Received from ')+current.name+(input.note?' · '+input.note:''));
 });
}
export async function editFinance(db:Firestore,uid:string,expected:FinanceAccount,input:Pick<FinanceAccount,'name'|'kind'|'phone'|'instructions'>){
 validateFinance({...expected,...input});await runTransaction(db,async tx=>{await manager(tx,db,uid);const ref=doc(db,'financeAccounts',expected.id),snapshot=await tx.get(ref);if(!snapshot.exists()||snapshot.data()!.version!==expected.version)throw Error('Account changed. Reopen before editing.');const before=snapshot.data()!;tx.update(ref,{...input,name:input.name.trim(),version:before.version+1,updatedBy:uid,updatedAt:serverTimestamp(),revisions:[...(before.revisions??[]),{name:before.name,kind:before.kind,phone:before.phone,instructions:before.instructions,editedAt:new Date().toISOString()}]});});
}
