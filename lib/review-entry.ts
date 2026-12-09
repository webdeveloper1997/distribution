import {reviewReturn} from './sale-return-writes';
import {hasAdminPermissions} from './account-access';
import {doc,runTransaction,serverTimestamp,type Firestore} from './firestore';
import {appendReceiptAccounts} from './cash-account-writes';
import {sameEntryVersion} from './entry-edit';
import type {Entry} from './ledger';
import {allocateSale,checkBalance,balanceEffect,type BalanceContext} from './trade-writes';
import {decodeEntry} from './entry-document';
import {makeTradeLine} from './stock-trade';
import {collection} from './firestore';
export async function reviewEntry(database:Firestore,uid:string,expected:Entry,decision:'approved'|'cancelled',context?:BalanceContext){
 if(expected.type==='sale-return')return reviewReturn(database,uid,expected,decision,context);
 const operationId=doc(collection(database,'inventoryOperations')).id;
 await runTransaction(database,async transaction=>{
  const ref=doc(database,'entries',expected.id),account=doc(database,'retailers',expected.retailerId);
  const [profile,snapshot,retailer]=await Promise.all([transaction.get(doc(database,'users',uid)),transaction.get(ref),transaction.get(account)]);
  if(profile.data()?.active!==true||!hasAdminPermissions(profile.data()?.role))throw Error('Only an active admin can verify entries.');
  if(!snapshot.exists()||!retailer.exists())throw Error('This entry or retailer no longer exists.');
  const current=decodeEntry(snapshot.data(),snapshot.id);
  if(current.status!=='pending'||!sameEntryVersion(current,expected))throw Error('This entry changed or was already reviewed. Refresh and review it again.');
  if(decision==='approved'&&current.itemsInvalid)throw Error('Correct the invalid product details before approving this invoice.');
  const applyingNote=current.type==='note-change'&&decision==='approved';
  if(applyingNote&&retailer.data()?.deletedAt)throw Error('Restore this retailer before approving its note changes, or cancel the proposal.');
  if(applyingNote&&(retailer.data()?.notes??'')!==current.baseNotes)throw Error('The retailer notes changed since this proposal. Cancel it and ask for a new note change.');
  if(decision==='approved'&&context)await checkBalance(transaction,database,context);
  if(decision==='approved'&&current.items?.length){if(!context)throw Error('Reload the retailer balance before approving inventory sales.');current.items=current.items.map(makeTradeLine);await allocateSale(transaction,database,uid,{...current,status:'approved'},null,operationId);}
  appendReceiptAccounts(transaction,database,current,{...current,status:decision},uid);
  transaction.update(ref,{status:decision,reviewedBy:uid,reviewedAt:serverTimestamp(),...(decision==='approved'&&context?{balanceBefore:context.before,balanceAfter:context.before+balanceEffect({...current,status:'approved'})}:{}),...(decision==='approved'&&current.items?.length?{tradeOperationId:operationId,itemsJson:JSON.stringify(current.items)}:{})});
  transaction.update(account,{ledgerUpdatedAt:serverTimestamp(),...(applyingNote?{notes:current.note}:{})});
 });
}
