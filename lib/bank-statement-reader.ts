import {db} from './firebase';
import {doc,getDocFromServer,where} from './firestore';
import {readAllPages} from './firestore-pages';
import {decodeEntry} from './entry-document';
import {bankStatement} from './bank-statement';
import type {CashAccountId,CashMovement} from './cash-accounts';
import type {Retailer} from './ledger';

export async function readBankStatement(id:CashAccountId,from:string,to:string,directory:ReadonlyMap<string,Retailer>,active:()=>boolean){
 if(!navigator.onLine)throw Error('Connect before preparing a bank ledger.');
 const ref=doc(db,'cashAccounts',id),before=await getDocFromServer(ref);
 if(before.metadata.hasPendingWrites)throw Error('Wait for queued account changes to sync.');
 if(!before.exists())throw Error('Set up this cash/account before sharing its ledger.');
 const [movements,receipts]=await Promise.all([
  Promise.all(['account','from','to'].map(field=>readAllPages('cashMovements',[where(field,'==',id)],active))).then(pages=>pages.flat()),
  readAllPages('entries',[where('paymentAccount','==',id)],active)
 ]);
 if(!active())throw Error('Loading cancelled.');
 const after=await getDocFromServer(ref);
 if(!after.exists())throw Error('The account was removed. Reopen its ledger.');
 const a=before.data(),b=after.data();
 if(after.metadata.hasPendingWrites||JSON.stringify(a)!==JSON.stringify(b))throw Error('The account changed while loading. Prepare the ledger again.');
 return bankStatement(id,{balance:b.balance??0,pending:b.pending??0},movements.map(d=>({...d.data(),id:d.id}) as CashMovement),receipts.map(d=>decodeEntry(d.data(),d.id)),directory,from,to);
}
