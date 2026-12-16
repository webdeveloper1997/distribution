import {collection,doc,getDocFromServer,getDocsFromServer,query,where,runTransaction,serverTimestamp,type Firestore} from './firestore';
import {makeDailyReport,type DailyReport} from './settlement-report';
import {decodeEntry} from './entry-document';
import type {Entry,Retailer} from './ledger';
import type {Expense,Handover} from './expenses';
import type {StaffMember} from './staff-directory';
import type {SettlementReport} from './settlement';
export async function publishDSR(db:Firestore,uid:string,report:DailyReport){
 const body=JSON.stringify(report);
 if(body.length>850000)throw Error('This report is too large to share. Contact the admin.');
 await runTransaction(db,async tx=>{
  const source=(await tx.get(doc(db,'settlementReports',report.date))).data(),ref=doc(db,'publishedDSR',report.date),old=(await tx.get(ref)).data();
  if(source?.version!==report.version)throw Error('The DSR approval changed. Reopen this date.');
  // Keep the first snapshot of a version. Receipt confirmations are applied live.
  if(old?.version===report.version)return;
  tx.set(ref,{version:report.version,body,by:uid,at:serverTimestamp()});
 });
}


// Publishing is awaited before the approval screen reports success. Snapshot
// subscriptions also fill in older approved dates when an admin opens them.
export async function publishApprovedDay(db:Firestore,uid:string,date:string,history:Entry[],directory:ReadonlyMap<string,Retailer>,staff:StaffMember[]){
 const [approval,day,expenses,handovers]=await Promise.all([
  getDocFromServer(doc(db,'settlementReports',date)),
  getDocsFromServer(query(collection(db,'entries'),where('date','==',date))),
  getDocsFromServer(query(collection(db,'expenses'),where('date','==',date),where('origin','==','dsr'))),
  getDocsFromServer(query(collection(db,'cashHandovers'),where('date','==',date)))
 ]);
 if(!approval.exists())throw Error('Approve this DSR before sharing.');
 const entries=[...history.filter(e=>e.date!==date),...day.docs.map(d=>decodeEntry(d.data(),d.id))];
 const model=makeDailyReport(approval.data() as SettlementReport,entries,directory,expenses.docs.map(d=>({...d.data(),id:d.id}) as Expense),handovers.docs.map(d=>({...d.data(),id:d.id}) as Handover),staff);
 await publishDSR(db,uid,model);
}
