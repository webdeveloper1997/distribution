import {doc,runTransaction,serverTimestamp,type Firestore} from './firestore';
import {recordDirectCash} from './cash-account-writes';
import type {CashAccountId} from './cash-accounts';
export type WalletRecoveryDeposit={id:string;owner:string;amount:number;account:CashAccountId;requestedAt?:unknown;confirmedAt?:unknown;rejectedAt?:unknown};
export type WalletDepositProof={date:string;reference:string;amount:number};
export function walletDepositReference(proof:WalletDepositProof,expectedAmount:number){
 if(proof.amount!==expectedAmount)throw Error('The amount received differs from the request. Check the difference before confirming.');
 const reference=proof.reference.trim().toUpperCase().replace(/[\s-]/g,'');
 if(!/^[A-Z0-9]{4,80}$/.test(reference))throw Error('Enter the payment reference from the receiving account.');
 return reference;
}
export async function confirmRecoveryDeposit(db:Firestore,uid:string,id:string,proof:WalletDepositProof){
 await runTransaction(db,async tx=>{
  const ref=doc(db,'walletRecoveryDeposits',id);
  const request=(await tx.get(ref)).data() as WalletRecoveryDeposit|undefined;
  if(!request||request.confirmedAt||request.rejectedAt)throw Error('This deposit is unavailable or already reviewed.');
  const reference=walletDepositReference(proof,request.amount);
  await recordDirectCash(db,uid,{id:'wallet-bank-'+request.account+'-'+reference,account:request.account,kind:'deposit',amount:request.amount,date:proof.date,note:'Wallet recovery deposit '+id},tx);
  tx.update(ref,{confirmedAt:serverTimestamp(),bankReference:reference});
 });
}
