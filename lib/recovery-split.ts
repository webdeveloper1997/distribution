import {parseAmount,money,type Entry} from './ledger';
import {cashAccountName,type PaymentAccountId} from './cash-accounts';
export type RecoverySplit={enabled:boolean;cashAmount:string;onlineAccount:PaymentAccountId|''};
export const emptyRecoverySplit=():RecoverySplit=>({enabled:false,cashAmount:'',onlineAccount:''});
export const splitRecoveryId=(id:string)=>id+'-online';
export function splitAmounts(total:number,value:RecoverySplit){
 const cash=parseAmount(value.cashAmount);if(!Number.isSafeInteger(total)||total>10000000000||cash>=total)throw Error('Cash must be greater than zero and less than the total recovery.');
 if(!['muhammad-easypaisa','col-abdul-waheed-easypaisa','albaraka-ct'].includes(value.onlineAccount))throw Error('Choose the account that received the online payment.');
 return {cash,online:total-cash,account:value.onlineAccount as PaymentAccountId};
}
export function validSplitDraft(value:unknown):value is RecoverySplit{const v=value as RecoverySplit;return !!v&&typeof v.enabled==='boolean'&&typeof v.cashAmount==='string'&&['','muhammad-easypaisa','col-abdul-waheed-easypaisa','albaraka-ct'].includes(v.onlineAccount);}
export function splitRecoveryPair(entry:Entry,entries:Entry[]){
 if(entry.type!=='recovery')return null;
 const cash=entry.id.endsWith('-online')?entries.find(e=>splitRecoveryId(e.id)===entry.id):entry,online=cash?entries.find(e=>e.id===splitRecoveryId(cash.id)):undefined;
 if(!cash||!online||cash.type!=='recovery'||online.type!=='recovery'||cash.paymentAccount!=='cash'||!['muhammad-easypaisa','col-abdul-waheed-easypaisa','albaraka-ct'].includes(online.paymentAccount??'')||cash.status==='cancelled'||online.status==='cancelled'||cash.retailerId!==online.retailerId||cash.createdBy!==online.createdBy||cash.createdAt!==online.createdAt||cash.date!==online.date)return null;
 return {cash,online};
}
export function validateSplitRecovery(cash:Entry,online:Entry){if(!splitRecoveryPair(cash,[cash,online])||cash.status!==online.status||cash.createdName!==online.createdName||![cash.amount,online.amount].every(n=>Number.isSafeInteger(n)&&n>0)||cash.amount+online.amount>10000000000)throw Error('Check both recovery payment amounts and their receiving accounts.');}
export function recoveryPaymentLabel(primary:Entry,online?:Entry){return online?`Cash · Rs ${money(primary.amount)}\n${cashAccountName(online.paymentAccount)} · Rs ${money(online.amount)}`:cashAccountName(primary.walletReceipt?'personal-wallet':primary.paymentAccount);}

// Presentation only: a cancelled cash portion must not remain in the online receipt balance.
export function recoveryReceiptEntry(entry:Entry,entries:Entry[]){if(entry.type!=='recovery'||!entry.id.endsWith('-online'))return entry;const cash=entries.find(e=>splitRecoveryId(e.id)===entry.id);if(cash?.status!=='cancelled'||cash.type!=='recovery'||cash.paymentAccount!=='cash'||cash.retailerId!==entry.retailerId||cash.createdBy!==entry.createdBy||cash.createdAt!==entry.createdAt||cash.date!==entry.date||cash.customerBalanceBefore===undefined)return entry;return {...entry,customerBalanceBefore:cash.customerBalanceBefore,customerBalanceAfter:cash.customerBalanceBefore-entry.amount};}
