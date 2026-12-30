import {collection,doc,runTransaction,serverTimestamp,type Firestore,type Transaction} from './firestore';
import {BackupJournalPaths,trackBackupWrites} from './backup-journal';

/** Experimental atomic journal wrapper. Not connected to app transactions.
 * Production cutover requires rules, old-client handling, and auditing all
 * privileged and test-workspace writers first.
 */
export async function runJournaledTransaction<T>(database:Firestore,write:(transaction:Transaction)=>Promise<T>):Promise<T>{
 const event=doc(collection(database,'backupJournal'));
 return runTransaction(database,async transaction=>{
  const paths=new BackupJournalPaths();
  const result=await write(trackBackupWrites(transaction,paths));
  if(paths.size)transaction.set(event,paths.record(serverTimestamp()));
  return result;
 });
}
