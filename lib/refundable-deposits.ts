import {doc,runTransaction,serverTimestamp,type Firestore} from './firestore';
import {recordDirectCash} from './cash-account-writes';
import {cashAccountId,type CashAccountId} from './cash-accounts';
import {validBusinessDate} from './expenses';

export type RefundableDeposit={
 id:string;customerId:string;description:string;amount:number;remaining:number;
 date:string;account:CashAccountId;version:number;lastRefundId?:string;lastRefundDate?:string;
};
type Payment={id:string;date:string;account:CashAccountId;amount:number};

export async function payRefundableDeposit(db:Firestore,uid:string,customerId:string,payment:Payment,description:string){
 description=description.trim();
 if(!description||description.length>200)throw Error('Enter a description for the refundable payment.');
 const ref=doc(db,'refundableDeposits',payment.id);
 await runTransaction(db,async tx=>{
  const [existing,customer,tag]=await Promise.all([
   tx.get(ref),tx.get(doc(db,'retailers',customerId)),tx.get(doc(db,'analyticsPlans','op-party-c'+customerId))
  ]);
  if(existing.exists())throw Error('This refundable deposit is already recorded.');
  const party=customer.data();
  if(party?.accountType!=='customer'||party.deletedAt||party.mergedInto||JSON.parse(tag.data()?.body??'null')?.line!=='Supply')
   throw Error('Choose an active customer tagged Supply.');
  await recordDirectCash(db,uid,{...payment,id:'refundable-paid-'+payment.id,kind:'withdrawal',note:'Refundable deposit · '+description},tx);
  const {id:_,...fields}=payment;
  tx.set(ref,{...fields,customerId,description,remaining:payment.amount,version:1,updatedBy:uid,updatedAt:serverTimestamp()});
 });
}
export async function receiveDepositRefund(db:Firestore,uid:string,deposit:RefundableDeposit,payment:Payment){
 const ref=doc(db,'refundableDeposits',deposit.id);
 await runTransaction(db,async tx=>{
  const current=(await tx.get(ref)).data() as RefundableDeposit|undefined;
  if(!current||current.version!==deposit.version)throw Error('This deposit changed. Reopen the refund form.');
  if(!cashAccountId(payment.account)||!validBusinessDate(payment.date)||payment.date<(current.lastRefundDate??current.date)
   ||!Number.isSafeInteger(payment.amount)||payment.amount<1||payment.amount>current.remaining)throw Error('Choose a valid refund date and an amount within the remaining balance.');
  const lastRefundId='refundable-received-'+deposit.id+'-'+(current.version+1);
  await recordDirectCash(db,uid,{...payment,id:lastRefundId,kind:'deposit',note:'Refund received · '+current.description},tx);
  tx.update(ref,{lastRefundId,lastRefundDate:payment.date,remaining:current.remaining-payment.amount,version:current.version+1,updatedBy:uid,updatedAt:serverTimestamp()});
 });
}
