import {doc,runTransaction,serverTimestamp,type Firestore} from './firestore';
export async function recordAccountContact(database:Firestore,uid:string,stillActive:()=>boolean){
 if(!stillActive())return false;
 const ref=doc(database,'accountPresence',uid);
 // Server transaction failures never queue a delayed timestamp as a ping.
 return runTransaction(database,async transaction=>{
  const snapshot=await transaction.get(ref);
  if(snapshot.metadata.fromCache||!stillActive())return false;
  transaction.set(ref,{lastSeenAt:serverTimestamp()});return true;
 },{maxAttempts:1});
}
