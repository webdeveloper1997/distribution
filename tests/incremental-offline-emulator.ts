// A dedicated process avoids Firestore SDK offline timers leaking into other tests.
import assert from 'node:assert/strict';
import {initializeApp} from 'firebase/app';
import {connectFirestoreEmulator,disableNetwork,doc,enableNetwork,getDocFromCache,getDocFromServer,getDocs,collection,getFirestore} from 'firebase/firestore';
import {journaledWriteBatch} from '../lib/backup-journal-writes';

async function run(){
 const app=initializeApp({projectId:'demo-incremental',apiKey:'demo',appId:'demo'},'offline-journal');
 const db=getFirestore(app);
 connectFirestoreEmulator(db,'127.0.0.1',18086);
 await disableNetwork(db);
 const batch=journaledWriteBatch(db);
 batch.set(doc(db,'entries','offline'),{amount:25});
 const pending=batch.commit();
 const local=await getDocFromCache(doc(db,'entries','offline'));
 assert.equal(local.metadata.hasPendingWrites,true);
 const base='http://127.0.0.1:18086/v1/projects/demo-incremental/databases/(default)/documents/';
 assert.equal((await fetch(base+'entries/offline')).status,404);
 const before=await (await fetch(base+'backupJournal')).json() as {documents?:unknown[]};
 assert.equal((before.documents??[]).length,0);
 await enableNetwork(db);
 await pending;
 const [sale,events]=await Promise.all([getDocFromServer(doc(db,'entries','offline')),getDocs(collection(db,'backupJournal'))]);
 assert.equal(sale.data()?.amount,25);
 const event=events.docs.find(item=>item.data().paths.includes('entries/offline'));
 assert.ok(event);
 const [saleRecord,eventRecord]=await Promise.all([fetch(base+'entries/offline').then(r=>r.json()),fetch(base+'backupJournal/'+event.id).then(r=>r.json())]) as [{updateTime:string},{updateTime:string}];
 assert.equal(saleRecord.updateTime,eventRecord.updateTime);
 console.log('Offline batch and journal synchronized together');
}

run().then(()=>process.exit(0),error=>{console.error(error);process.exit(1);});
