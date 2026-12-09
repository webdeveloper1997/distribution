import {appendNumberClaim} from './number-claims';
import {doc,serverTimestamp,writeBatch} from './firestore';
import {db,requireUserId} from './firebase';
import {appendReceiptAccounts} from './cash-account-writes';
import {publishLedgerMutation} from './ledger-sync';
import {submission,type BusinessRole} from './verification';
import {encodeEntry} from './entry-document';
import type {Entry} from './ledger';

export function createLedgerEntry(entry:Entry,role:BusinessRole){
 if(entry.type==='promise')throw Error('Payment plans are no longer supported.');
 const attributed=submission(entry,role,requireUserId());
 const id=attributed.id,data=encodeEntry(attributed);const batch=writeBatch(db);
 batch.set(doc(db,'entries',id),data);
 appendNumberClaim(batch,db,attributed,requireUserId());
 appendReceiptAccounts(batch,db,null,attributed,requireUserId());
 batch.update(doc(db,'retailers',entry.retailerId),{ledgerUpdatedAt:serverTimestamp()});
 publishLedgerMutation({entry:attributed});
 return batch.commit().catch(error=>{publishLedgerMutation({entry:attributed,rollback:true});throw error;});
}
