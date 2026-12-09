import {doc,writeBatch,serverTimestamp,type Firestore} from './firestore';
import {appendNumberClaim} from './number-claims';
import {appendReceiptAccounts} from './cash-account-writes';
import {encodeEntry} from './entry-document';
import {publishLedgerMutation} from './ledger-sync';
import {submission,type BusinessRole} from './verification';
import {validateSplitRecovery} from './recovery-split';
import type {Entry} from './ledger';
export function createSplitRecovery(db:Firestore,uid:string,role:BusinessRole,cash:Entry,online:Entry){
 const entries=[submission(cash,role,uid),submission(online,role,uid)];validateSplitRecovery(entries[0],entries[1]);
 const batch=writeBatch(db);for(const entry of entries){batch.set(doc(db,'entries',entry.id),encodeEntry(entry));appendNumberClaim(batch,db,entry,uid);appendReceiptAccounts(batch,db,null,entry,uid);}
 batch.update(doc(db,'retailers',cash.retailerId),{ledgerUpdatedAt:serverTimestamp()});for(const entry of entries)publishLedgerMutation({entry});
 return batch.commit().catch(error=>{for(const entry of entries)publishLedgerMutation({entry,rollback:true});throw error;});
}
