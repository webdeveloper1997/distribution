import {doc,runTransaction,serverTimestamp,type Firestore} from './firestore';
import {hasAdminPermissions,type AccountProfile} from './account-access';
import {customerOpeningRecord,canSetCustomerOpening} from './customer-opening';
import {ledgerVersion} from './ledger-sync';
import type {Retailer} from './ledger';

export async function setCustomerOpeningBalance(db:Firestore,profile:AccountProfile,expected:Retailer,amountPaisa:number){
 const record=customerOpeningRecord(profile,amountPaisa,expected.asOf,serverTimestamp());
 await runTransaction(db,async tx=>{
  const actor=await tx.get(doc(db,'users',profile.uid));if(!actor.data()?.active||!hasAdminPermissions(actor.data()?.role))throw Error('Only admin and accountant can set customer opening balances.');
  const ref=doc(db,'retailers',expected.id),snapshot=await tx.get(ref);if(!snapshot.exists())throw Error('Customer unavailable.');const current={...snapshot.data(),id:expected.id} as Retailer;
  if(current.accountType!=='customer'||current.deletedAt||current.mergedInto)throw Error('Select an active customer.');
  if(current.customerOpening?.amountPaisa===amountPaisa&&current.customerOpening.date===record.date)return;
  if(!canSetCustomerOpening(current))throw Error('The opening balance is already recorded and cannot be replaced.');
  if(current.asOf!==expected.asOf||ledgerVersion(current.ledgerUpdatedAt)!==ledgerVersion(expected.ledgerUpdatedAt))throw Error('Customer changed. Refresh the account before setting its opening balance.');
  tx.update(ref,{opening:[amountPaisa,0,0,0],customerOpening:record,ledgerUpdatedAt:serverTimestamp()});
 });
}
