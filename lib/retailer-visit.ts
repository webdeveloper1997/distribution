import {splitRecoveryPair,splitRecoveryId,validateSplitRecovery} from './recovery-split';
import {type Entry} from './ledger';
import {paymentAccountId} from './cash-accounts';
import {saleTotal} from './sale-discount';
export const visitRecoveryId=(saleId:string)=>saleId+'-recovery';
// The deterministic sibling ID keeps two ordinary, independently reviewable
// ledger entries together without changing old entries or their references.
export function visitPair(entry:Entry,entries:Entry[]){
 const primary=splitRecoveryPair(entry,entries)?.cash??entry;
 const sale=primary.type==='recovery'?entries.find(row=>visitRecoveryId(row.id)===primary.id||splitRecoveryId(visitRecoveryId(row.id))===primary.id):primary;
 const cash=sale?entries.find(row=>row.id===visitRecoveryId(sale.id)):undefined,online=sale?entries.find(row=>row.id===splitRecoveryId(visitRecoveryId(sale.id))):undefined;
 const recovery=cash&&cash.status!=='cancelled'?cash:online;
 if(!sale||!recovery||!['sale','cash-sale'].includes(sale.type)||recovery.type!=='recovery'||sale.status==='cancelled'||recovery.status==='cancelled'||sale.itemsInvalid||recovery.itemsInvalid||sale.retailerId!==recovery.retailerId||sale.createdBy!==recovery.createdBy||sale.createdAt!==recovery.createdAt||sale.date!==recovery.date)return null;
 return {sale,recovery};
}
export function validateVisit(sale:Entry,recovery:Entry,online?:Entry){
 if(online)validateSplitRecovery(recovery,online);
 if(!visitPair(sale,[sale,recovery])||recovery.id!==visitRecoveryId(sale.id)||sale.date!==recovery.date||sale.createdName!==recovery.createdName||sale.status!==recovery.status||saleTotal(sale.items??[],sale.discountPaisa??0)!==sale.amount||!Number.isSafeInteger(recovery.amount)||recovery.amount<=0||recovery.amount>10000000000||!paymentAccountId(recovery.paymentAccount)||sale.type==='cash-sale'&&!paymentAccountId(sale.paymentAccount))throw Error('Check the sale and recovery details.');
}
