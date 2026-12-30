import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase/app';
import {connectFirestoreEmulator,doc,getDoc,getDocs,collection,getFirestore,runTransaction,serverTimestamp,setDoc,writeBatch,terminate} from 'firebase/firestore';
import {BackupJournalPaths,trackBackupWrites} from '../lib/backup-journal';
import {runJournaledTransaction} from '../lib/backup-journal-writes';

const app=initializeApp({projectId:'demo-incremental',apiKey:'demo',appId:'demo'},'backup-journal-test');
const db=getFirestore(app);
connectFirestoreEmulator(db,'127.0.0.1',18086);
after(async()=>{await terminate(db);await deleteApp(app);});

test('tracked batch records every final document path atomically',async()=>{
 const batch=writeBatch(db),paths=new BackupJournalPaths(),writer=trackBackupWrites(batch,paths);
 writer.set(doc(db,'retailers','r1'),{balance:50});
 writer.set(doc(db,'entries','e1'),{amount:50});
 batch.set(doc(db,'backupJournal','batch'),paths.record(serverTimestamp()));
 await batch.commit();
 const [journal,account]=await Promise.all([getDoc(doc(db,'backupJournal','batch')),getDoc(doc(db,'retailers','r1'))]);
 assert.deepEqual(journal.data()?.paths,['entries/e1','retailers/r1']);
 assert.equal(account.data()?.balance,50);
 assert.ok(journal.data()?.committedAt);
});
test('transaction retries preserve one journal record per committed operation',async()=>{
 await setDoc(doc(db,'cashAccounts','cash'),{balance:0});
 await Promise.all(['one','two'].map(id=>runTransaction(db,async transaction=>{
  const ref=doc(db,'cashAccounts','cash'),current=await transaction.get(ref);
  const paths=new BackupJournalPaths(),writer=trackBackupWrites(transaction,paths);
  writer.update(ref,{balance:current.data()!.balance+1});
  transaction.set(doc(db,'backupJournal',id),paths.record(serverTimestamp()));
 })));
 const [cash,events]=await Promise.all([getDoc(doc(db,'cashAccounts','cash')),getDocs(collection(db,'backupJournal'))]);
 assert.equal(cash.data()?.balance,2);
 assert.equal(events.size,3);
 for(const id of ['one','two'])assert.deepEqual(events.docs.find(d=>d.id===id)?.data().paths,['cashAccounts/cash']);
});

test('experimental wrapper commits paths with updates and skips read-only operations',async()=>{
 await runJournaledTransaction(db,async tx=>{
  const ref=doc(db,'cashAccounts','cash');
  const snapshot=await tx.get(ref);
  tx.update(ref,{balance:snapshot.data()!.balance+3});
 });
 await runJournaledTransaction(db,async tx=>{await tx.get(doc(db,'cashAccounts','cash'));});
 const [cash,events]=await Promise.all([getDoc(doc(db,'cashAccounts','cash')),getDocs(collection(db,'backupJournal'))]);
 assert.equal(cash.data()?.balance,5);
 assert.equal(events.size,4);
 const added=events.docs.find(d=>!['batch','one','two'].includes(d.id));
 assert.deepEqual(added?.data().paths,['cashAccounts/cash']);
 assert.ok(added?.data().committedAt);
});

test('failed transaction publishes neither business changes nor a journal entry',async()=>{
 await assert.rejects(runJournaledTransaction(db,async tx=>{
  tx.update(doc(db,'cashAccounts','cash'),{balance:999});
  throw Error('Simulated failure');
 }),/Simulated failure/);
 const [cash,events]=await Promise.all([getDoc(doc(db,'cashAccounts','cash')),getDocs(collection(db,'backupJournal'))]);
 assert.equal(cash.data()?.balance,5);
 assert.equal(events.size,4);
});
