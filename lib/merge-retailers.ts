import {hasAdminPermissions} from './account-access';
import {collection,doc,runTransaction,serverTimestamp,type Firestore} from './firestore';
import {makeMergedRetailer,sameMergeSource} from './retailer-merge';
import {today,type Retailer} from './ledger';

export type MergeRequest={name:string;sources:Retailer[];primaryId:string;keepAllContacts?:boolean};
export async function executeRetailerMerge(database:Firestore,userId:string,input:MergeRequest){
 const target=doc(collection(database,'retailers'));
 makeMergedRetailer(input.name,input.sources,target.id,input.primaryId,today(),input.keepAllContacts);
 await runTransaction(database,async transaction=>{
  const [member,...snapshots]=await Promise.all([transaction.get(doc(database,'users',userId)),...input.sources.map(r=>transaction.get(doc(database,'retailers',r.id)))]);
  if(member.data()?.active!==true||!hasAdminPermissions(member.data()?.role))throw Error('Only an active admin can merge retailers.');
  const sources=snapshots.map((snapshot,i)=>{if(!snapshot.exists())throw Error('A selected retailer no longer exists.');const current={...snapshot.data(),id:snapshot.id} as Retailer;if(!sameMergeSource(current,input.sources[i]))throw Error('These accounts changed. Let the ledger sync, then review the merge again.');return current;});
  const {id,...data}=makeMergedRetailer(input.name,sources,target.id,input.primaryId,today(),input.keepAllContacts);
  transaction.set(target,{...data,mergedAt:serverTimestamp(),mergedBy:userId});
  for(const source of sources)transaction.update(doc(database,'retailers',source.id),{mergedInto:id,mergedIntoAt:serverTimestamp(),mergedIntoBy:userId});
 });
 return target.id;
}
