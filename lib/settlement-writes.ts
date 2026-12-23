import {collection,doc,getDocFromServer,getDocsFromServer,query,where,runTransaction,serverTimestamp,type Firestore} from './firestore';
import {decodeEntry} from './entry-document';
import {ledgerVersion} from './ledger-sync';
import {confirmedLedger,today,type Entry,type Retailer} from './ledger';
import {reviewEntry} from './review-entry';
import {isLegacyStaffCash} from './staff-cash-effects';
import {appendReceiptAccounts} from './cash-account-writes';
import {sameEntryVersion} from './entry-edit';
import {entryContent,sameReviewedContent,entryStamp,expenseStamp} from './settlement';
import {reviewExpense} from './expense-writes';
import {dsrExpenses,type Expense,type Handover} from './expenses';
import type {AccountProfile} from './account-access';
import {dsrStaffCash} from './dsr-staff-cash';
import type {StaffTransfer} from './staff-transfers';
import {cashToVerify,type VerifiedDSRCash} from './dsr-cash-requests';
import {recorderName} from './document-numbers';
export async function freshBalanceContext(db:Firestore,entry:Pick<Entry,'retailerId'>){
 const directory=new Map<string,Retailer>();async function read(id:string){const snapshot=await getDocFromServer(doc(db,'retailers',id));if(!snapshot.exists())throw Error('Retailer missing.');const r={...snapshot.data(),id} as Retailer;directory.set(id,r);return r;}
 let root=await read(entry.retailerId);const seen=new Set<string>();while(root.mergedInto){if(seen.has(root.id))throw Error('Invalid retailer merge.');seen.add(root.id);root=await read(root.mergedInto);}
 const accounts:Retailer[]=[];async function visit(r:Retailer){if(accounts.some(a=>a.id===r.id))throw Error('Invalid retailer lineage.');accounts.push(r);for(const id of r.mergeSourceIds??[])await visit(await read(id));}await visit(root);
 const entries:Entry[]=[];for(const r of accounts){const rows=await getDocsFromServer(query(collection(db,'entries'),where('retailerId','==',r.id)));for(const row of rows.docs)entries.push(decodeEntry(row.data(),row.id));}
 return {before:confirmedLedger(root,entries,today(),directory).balance,checks:accounts.map(r=>({id:r.id,version:ledgerVersion(r.ledgerUpdatedAt)}))};
}
export async function adoptLegacyStaffCash(db:Firestore,uid:string,expected:Entry){return runTransaction(db,async tx=>{const ref=doc(db,'entries',expected.id),snapshot=await tx.get(ref);if(!snapshot.exists())throw Error('Entry missing.');const current=decodeEntry(snapshot.data(),snapshot.id);if(current.cashCustody==='staff'&&current.cashCustodyMigratedBy&&sameReviewedContent(current,expected))return current;if(!isLegacyStaffCash(current)||!sameEntryVersion(current,expected))throw Error('This cash entry changed. Refresh before confirming.');const next={...current,cashCustody:'staff' as const,cashCustodyMigratedBy:uid};appendReceiptAccounts(tx,db,current,next,uid);tx.update(ref,{cashCustody:'staff',cashCustodyMigratedBy:uid,cashCustodyMigratedAt:serverTimestamp()});tx.update(doc(db,'retailers',current.retailerId),{ledgerUpdatedAt:serverTimestamp()});return next;});}
async function readInGroups<T>(values:readonly T[],read:(value:T)=>Promise<void>){
 for(let i=0;i<values.length;i+=8)await Promise.all(values.slice(i,i+8).map(read));
}
async function assertRetailerDSREntries(db:Firestore,entries:Entry[]){
 await readInGroups([...new Set(entries.map(e=>e.retailerId))],async id=>{const snapshot=await getDocFromServer(doc(db,'retailers',id));if(!snapshot.exists()||snapshot.data().accountType)throw Error('Only retailer transactions can be confirmed in DSR.');});
}
export async function approveEntries(db:Firestore,uid:string,entries:Entry[],progress?:(message:string)=>void){
 await assertRetailerDSREntries(db,entries);
 await reviewPendingEntries(db,uid,entries,progress);
}
async function reviewPendingEntries(db:Firestore,uid:string,entries:Entry[],progress?:(message:string)=>void){
 for(let i=0;i<entries.length;i++){const expected=entries[i];progress?.(`Confirming entry ${i+1} of ${entries.length}`);const snapshot=await getDocFromServer(doc(db,'entries',expected.id));if(!snapshot.exists())throw Error('An entry was removed. Refresh the DSR.');let current=decodeEntry(snapshot.data(),snapshot.id);if(!sameReviewedContent(current,expected)||current.status==='cancelled')throw Error('An entry changed. Refresh and review it before approval.');if(current.status==='approved'||current.status===undefined)continue;if(isLegacyStaffCash(current))current=await adoptLegacyStaffCash(db,uid,current);await reviewEntry(db,uid,current,'approved',await freshBalanceContext(db,current));}
}
export async function approveExpenses(db:Firestore,uid:string,expenses:Expense[]){for(const expected of expenses.filter(e=>e.status==='pending')){const snapshot=await getDocFromServer(doc(db,'expenses',expected.id));if(!snapshot.exists())throw Error('Expense missing.');const current={...snapshot.data(),id:snapshot.id} as Expense;if(current.status==='approved'&&current.version===expected.version+1)continue;if(current.version!==expected.version||current.status!=='pending')throw Error('An expense changed. Refresh before approval.');await reviewExpense(db,uid,current,'approved');}}
export async function approveDay(db:Firestore,profile:AccountProfile,date:string,entries:Entry[],expenses:Expense[],handovers:Handover[],progress?:(message:string)=>void,verifiedCash?:VerifiedDSRCash[]){
 expenses=dsrExpenses(expenses);
 await assertRetailerDSREntries(db,entries);
 if(entries.length>500||expenses.length>500||handovers.length>500)throw Error('This report exceeds the supported daily size.');
 if(entries.some(e=>e.status==='pending'&&e.paymentAccount&&e.paymentAccount!=='cash'&&(e.type==='cash-sale'||e.type==='recovery')))throw Error('Confirm each online account separately first.');
 const transfers=await getDocsFromServer(dsrTransferQuery(db,date));
 const cashStates=dsrStaffCash(date,entries,expenses,handovers,transfers.docs.map(d=>({...d.data(),id:d.id}) as StaffTransfer));
 if(verifiedCash){
  const expected=cashToVerify(cashStates);
  if(JSON.stringify(expected)!==JSON.stringify(verifiedCash.map(({staffId,amount})=>({staffId,amount})).sort((a,b)=>a.staffId.localeCompare(b.staffId))))throw Error('Cash for this date changed. Review the amount and verify again.');
  if(expected.length>5)throw Error('Too many staff cash requests for one DSR.');
 }else if(cashStates.some(row=>row.needsHandover))throw Error('Record the actual cash handover for each staff member with cash remaining on this DSR first.');
 if(expenses.some(e=>e.status==='pending'))throw Error('Verify or cancel pending expenses in DSR step 3 first.');
 await reviewPendingEntries(db,profile.uid,entries.filter(e=>e.status==='pending'),progress);
 const entryVersions:Record<string,string>={},expenseVersions:Record<string,string>={};
 progress?.('Checking confirmed entries');
 await readInGroups(entries,async expected=>{const s=await getDocFromServer(doc(db,'entries',expected.id));if(!s.exists())throw Error('Entry missing.');const current=decodeEntry(s.data(),s.id);if(!sameReviewedContent(current,expected)||current.status==='pending'||(current.status==='cancelled')!==(expected.status==='cancelled'))throw Error('The DSR changed during approval. Review the remaining items.');entryVersions[current.id]=entryStamp(current);});
 await readInGroups(expenses,async expected=>{const s=await getDocFromServer(doc(db,'expenses',expected.id));if(!s.exists())throw Error('Expense missing.');const current={...s.data(),id:s.id} as Expense;if(current.status==='pending'||current.status!==expected.status&&!(expected.status==='pending'&&current.status==='approved')||current.version!==expected.version+(expected.status==='pending'?1:0))throw Error('An expense changed during approval. Refresh the DSR.');expenseVersions[current.id]=expenseStamp(current);});
 if(verifiedCash){
  const latest=await Promise.all([
   getDocsFromServer(query(collection(db,'cashHandovers'),where('date','==',date))),
   getDocsFromServer(dsrTransferQuery(db,date))
  ]);
  const receipts=latest[0].docs.map(d=>({...d.data(),id:d.id}) as Handover);
  const transferRows=latest[1].docs.map(d=>({...d.data(),id:d.id}) as StaffTransfer);
  if(latest.some(snapshot=>snapshot.metadata.hasPendingWrites)||
   JSON.stringify(receipts.map(h=>[h.id,h.amount]).sort())!==JSON.stringify(handovers.map(h=>[h.id,h.amount]).sort())||
   JSON.stringify(cashToVerify(dsrStaffCash(date,entries,expenses,receipts,transferRows)))!==JSON.stringify(cashToVerify(cashStates)))throw Error('Cash for this date changed. Review the amount and verify again.');
 }
 progress?.('Saving approved report');
 await runTransaction(db,async tx=>{
  const ref=doc(db,'settlementReports',date),before=await tx.get(ref);
  const version=(before.data()?.version??0)+1,approvedName=recorderName(profile),approvedAt=serverTimestamp();
  const oldIds=Object.keys(before.data()?.cashRequests??{});
  const previous=await Promise.all(oldIds.map(id=>tx.get(doc(db,'dsrCashRequests',id))));
  const previousReceipts=await Promise.all(oldIds.map(id=>tx.get(doc(db,'cashHandovers','dsr-cash-'+id))));
  const requests=(verifiedCash??[]).map(row=>({...row,id:date+'-'+version+'-'+row.staffId}));
  const snapshotIds=new Set(handovers.map(h=>h.id));
  for(const [index,old] of previous.entries()){
   const record=old.data(),receipt=previousReceipts[index].data();
   const receivedInSnapshot=handovers.filter(h=>h.dsrRequestId===old.id).reduce((sum,h)=>sum+h.amount,0);
   if((record?.receivedAmount??receipt?.amount??0)>receivedInSnapshot)throw Error('A partial cash receipt was just confirmed. Wait for the DSR to sync and retry.');
   if(receipt&&!snapshotIds.has('dsr-cash-'+old.id))throw Error('A cash receipt was just confirmed. Wait for the DSR to sync and retry.');
   if(record&&['pending','not-received'].includes(record.status)){
    tx.update(old.ref,receipt?{status:'received',receivedBy:receipt.createdBy,receivedName:receipt.createdName,receivedAt:receipt.createdAt}:{status:'superseded'});
   }
  }
  tx.set(ref,{date,entryVersions,expenseVersions,handoverIds:[...snapshotIds],approvedBy:profile.uid,approvedName,approvedAt,version,
   ...(verifiedCash?{cashRequests:Object.fromEntries(requests.map(row=>[row.id,row.amount]))}:{})});
  for(const {id,...row} of requests)tx.set(doc(db,'dsrCashRequests',id),{...row,date,reportVersion:version,status:'pending',approvedBy:profile.uid,approvedName,approvedAt});
 });
}
import {dsrTransferQuery} from './dsr-transfer-query';
