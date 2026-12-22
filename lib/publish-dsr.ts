import {collection,doc,getDocFromServer,getDocsFromServer,query,where,runTransaction,serverTimestamp,type Firestore} from './firestore';
import {makeDailyReport,type DailyReport} from './settlement-report';
import {decodeEntry} from './entry-document';
import type {StaffTransfer} from './staff-transfers';
import type {Entry,Retailer} from './ledger';
import type {Expense,Handover} from './expenses';
import type {StaffMember} from './staff-directory';
import type {SettlementReport} from './settlement';
export async function publishDSR(db:Firestore,uid:string,report:DailyReport){
 await runTransaction(db,async tx=>{
  const source=(await tx.get(doc(db,'settlementReports',report.date))).data(),ref=doc(db,'publishedDSR',report.date),old=(await tx.get(ref)).data();
  if(source?.version!==report.version)throw Error('The DSR approval changed. Reopen this date.');
  // The approved sales snapshot remains fixed. Refresh only the wallet custody disclosure.
  let next=report;
  if(old?.version===report.version){
   if(!report.walletTransfers)return;
   const previous=JSON.parse(old.body) as DailyReport;
   if(JSON.stringify(previous.walletTransfers??[])===JSON.stringify(report.walletTransfers))return;
   next={...previous,walletTransfers:report.walletTransfers};
  }
  const body=JSON.stringify(next);
  if(body.length>850000)throw Error('This report is too large to share. Contact the admin.');
  tx.set(ref,{version:report.version,body,by:uid,at:serverTimestamp()});
 });
}


// Publishing is awaited before the approval screen reports success. Snapshot
// subscriptions also fill in older approved dates when an admin opens them.
export async function publishApprovedDay(db:Firestore,uid:string,date:string,history:Entry[],directory:ReadonlyMap<string,Retailer>,staff:StaffMember[]){
 const [approval,day,expenses,handovers,transfers]=await Promise.all([
  getDocFromServer(doc(db,'settlementReports',date)),
  getDocsFromServer(query(collection(db,'entries'),where('date','==',date))),
  getDocsFromServer(query(collection(db,'expenses'),where('date','==',date),where('origin','==','dsr'))),
  getDocsFromServer(query(collection(db,'cashHandovers'),where('date','==',date))),
  getDocsFromServer(dsrTransferQuery(db,date))
 ]);
 if(!approval.exists())throw Error('Approve this DSR before sharing.');
 const entries=[...history.filter(e=>e.date!==date),...day.docs.map(d=>decodeEntry(d.data(),d.id))];
 const model=makeDailyReport(approval.data() as SettlementReport,entries,directory,expenses.docs.map(d=>({...d.data(),id:d.id}) as Expense),handovers.docs.map(d=>({...d.data(),id:d.id}) as Handover),staff,transfers.docs.map(d=>({...d.data(),id:d.id}) as StaffTransfer));
 await publishDSR(db,uid,model);
}
import {dsrTransferQuery} from './dsr-transfer-query';
