import {collection,doc,runTransaction,serverTimestamp,writeBatch,type Firestore,type Transaction,type WriteBatch,
 type DocumentReference,type CollectionReference,type setDoc,type updateDoc,type deleteDoc,type addDoc} from './firestore';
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

/** Experimental batch wrapper; never used by the live app until cutover. */
export function journaledWriteBatch(database:Firestore):WriteBatch{
 const event=doc(collection(database,'backupJournal'));
 const batch=writeBatch(database),paths=new BackupJournalPaths();
 let committed=false;
 return new Proxy(batch,{
  get(target,key,receiver){
   const value=Reflect.get(target,key,target);
   if(key==='commit')return ()=>{
    if(committed)return Promise.reject(Error('This batch has already been committed.'));
    committed=true;
    if(paths.size)target.set(event,paths.record(serverTimestamp()));
    return target.commit();
   };
   if(typeof value!=='function')return value;
   if(key!=='set'&&key!=='update'&&key!=='delete')return value.bind(target);
   return (...args:unknown[])=>{
    if(committed)throw Error('This batch has already been committed.');
    const ref=args[0] as {path?:unknown}|undefined;
    if(typeof ref?.path!=='string')throw Error('Cannot journal a write without a document path.');
    paths.add(ref.path);
    const result=Reflect.apply(value,target,args);
    return result===target?receiver:result;
   };
  }
 });
}

/** Experimental equivalents for direct SDK writes. Not connected to the app. */
export const journaledSetDoc=((...args:unknown[])=>{
 const ref=args[0] as DocumentReference;
 const batch=journaledWriteBatch(ref.firestore);
 Reflect.apply(batch.set,batch,args);
 return batch.commit();
}) as typeof setDoc;

export const journaledUpdateDoc=((...args:unknown[])=>{
 const ref=args[0] as DocumentReference;
 const batch=journaledWriteBatch(ref.firestore);
 Reflect.apply(batch.update,batch,args);
 return batch.commit();
}) as typeof updateDoc;

export const journaledDeleteDoc=((ref:DocumentReference)=>{
 const batch=journaledWriteBatch(ref.firestore);
 batch.delete(ref);
 return batch.commit();
}) as typeof deleteDoc;

export const journaledAddDoc=(async (ref:CollectionReference,data:unknown)=>{
 const target=doc(ref),batch=journaledWriteBatch(ref.firestore);
 Reflect.apply(batch.set,batch,[target,data]);
 await batch.commit();
 return target;
}) as typeof addDoc;
