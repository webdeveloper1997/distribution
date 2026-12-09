import {hasAdminPermissions} from './account-access';
import {deleteField,doc,runTransaction,serverTimestamp,type Firestore} from './firestore';
import type {Retailer} from './ledger';
export async function setRetailerDeleted(database:Firestore,uid:string,retailer:Retailer,deleted:boolean){
 await runTransaction(database,async transaction=>{
  const ref=doc(database,'retailers',retailer.id);
  const [profile,snapshot]=await Promise.all([transaction.get(doc(database,'users',uid)),transaction.get(ref)]);
  if(profile.data()?.active!==true||!hasAdminPermissions(profile.data()?.role))throw Error('Only an active admin can delete or restore retailers.');
  if(!snapshot.exists())throw Error('This retailer no longer exists.');
  const current=snapshot.data();
  if(current.mergedInto)throw Error('Open the current merged retailer instead of deleting an original source account.');
  if(!!current.deletedAt===deleted)throw Error(deleted?'This retailer was already deleted.':'This retailer was already restored.');
  if(current.name!==retailer.name)throw Error('The retailer name changed. Reopen its account and try again.');
  transaction.update(ref,deleted?{deletedAt:serverTimestamp(),deletedBy:uid}:{deletedAt:deleteField(),deletedBy:deleteField()});
 });
}
