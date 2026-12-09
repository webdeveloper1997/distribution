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
import {recorderName} from './document-numbers';
export async function freshBalanceContext(db:Firestore,entry:Entry){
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
export async function approveDay(db:Firestore,profile:AccountProfile,date:string,entries:Entry[],expenses:Expense[],handovers:Handover[],progress?:(message:string)=>void){
 expenses=dsrExpenses(expenses);
 await assertRetailerDSREntries(db,entries);
 if(entries.length>500||expenses.length>500||handovers.length>500)throw Error('This report exceeds the supported daily size.');
 if(entries.some(e=>e.status==='pending'&&e.paymentAccount&&e.paymentAccount!=='cash'&&(e.type==='cash-sale'||e.type==='recovery')))throw Error('Confirm each online account separately first.');
 const staffIds=new Set(entries.filter(e=>(e.cashCustody==='staff'||isLegacyStaffCash(e))&&e.paymentAccount==='cash'&&e.status!=='cancelled'&&(e.type==='cash-sale'||e.type==='recovery')).map(e=>e.createdBy!));for(const uid of staffIds)if(!handovers.some(h=>h.staffId===uid))throw Error('Record the actual cash handover for each staff member first.');
 if(expenses.some(e=>e.status==='pending'))throw Error('Verify or cancel pending expenses in DSR step 3 first.');
 await reviewPendingEntries(db,profile.uid,entries.filter(e=>e.status==='pending'),progress);
 const entryVersions:Record<string,string>={},expenseVersions:Record<string,string>={};
 progress?.('Checking confirmed entries');
 await readInGroups(entries,async expected=>{const s=await getDocFromServer(doc(db,'entries',expected.id));if(!s.exists())throw Error('Entry missing.');const current=decodeEntry(s.data(),s.id);if(!sameReviewedContent(current,expected)||current.status==='pending'||(current.status==='cancelled')!==(expected.status==='cancelled'))throw Error('The DSR changed during approval. Review the remaining items.');entryVersions[current.id]=entryStamp(current);});
 await readInGroups(expenses,async expected=>{const s=await getDocFromServer(doc(db,'expenses',expected.id));if(!s.exists())throw Error('Expense missing.');const current={...s.data(),id:s.id} as Expense;if(current.status==='pending'||current.status!==expected.status&&!(expected.status==='pending'&&current.status==='approved')||current.version!==expected.version+(expected.status==='pending'?1:0))throw Error('An expense changed during approval. Refresh the DSR.');expenseVersions[current.id]=expenseStamp(current);});
 progress?.('Saving approved report');
 await runTransaction(db,async tx=>{const ref=doc(db,'settlementReports',date),before=await tx.get(ref);tx.set(ref,{date,entryVersions,expenseVersions,handoverIds:handovers.map(h=>h.id),approvedBy:profile.uid,approvedName:recorderName(profile),approvedAt:serverTimestamp(),version:(before.data()?.version??0)+1});});
}
