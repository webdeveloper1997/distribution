import {doc,runTransaction,serverTimestamp,type Firestore} from './firestore';
import {recordDirectCash} from './cash-account-writes';
import type {CashAccountId} from './cash-accounts';
export type WalletRecoveryDeposit={id:string;owner:string;amount:number;account:CashAccountId;confirmedAt?:unknown};
export async function confirmRecoveryDeposit(db:Firestore,uid:string,id:string,date:string){
 await runTransaction(db,async tx=>{
  const ref=doc(db,'walletRecoveryDeposits',id);
  const request=(await tx.get(ref)).data() as WalletRecoveryDeposit|undefined;
  if(!request||request.confirmedAt)throw Error('This deposit is unavailable or already confirmed.');
  await recordDirectCash(db,uid,{id:'wallet-recovery-'+id,account:request.account,kind:'deposit',amount:request.amount,date,note:'Wallet recovery deposit'},tx);
  tx.update(ref,{confirmedAt:serverTimestamp()});
 });
}
