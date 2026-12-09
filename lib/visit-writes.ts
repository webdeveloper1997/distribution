import {doc,writeBatch,serverTimestamp,type Firestore} from './firestore';
import {appendNumberClaim} from './number-claims';
import {appendVisitAccounts} from './cash-account-writes';
import {submission,type BusinessRole} from './verification';
import {encodeEntry} from './entry-document';
import {publishLedgerMutation} from './ledger-sync';
import {validateVisit} from './retailer-visit';
import type {Entry} from './ledger';
export function createPendingVisit(db:Firestore,uid:string,role:BusinessRole,sale:Entry,recovery:Entry,online?:Entry){
 if(role==='admin'||role==='accountant')throw Error('Approved visits must post stock in a transaction.');
 const entries=[submission(sale,role,uid),submission(recovery,role,uid),...(online?[submission(online,role,uid)]:[])];validateVisit(entries[0],entries[1],entries[2]);const batch=writeBatch(db);
 for(const entry of entries){batch.set(doc(db,'entries',entry.id),encodeEntry(entry));appendNumberClaim(batch,db,entry,uid);}
 appendVisitAccounts(batch,db,entries[0],entries[1],uid,entries[2]);batch.update(doc(db,'retailers',sale.retailerId),{ledgerUpdatedAt:serverTimestamp()});
 for(const entry of entries)publishLedgerMutation({entry});
 return batch.commit().catch(error=>{for(const entry of entries)publishLedgerMutation({entry,rollback:true});throw error;});
}
