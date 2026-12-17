import {doc,serverTimestamp,runTransaction,where} from './firestore';
import {db} from './firebase';
import {readReportRows,reportSession} from './report-session';
import {checkPlan,type Plan} from './management';

export function openBusinessReport(from:string,to:string){
 return reportSession(from,to,(name,...filters)=>readReportRows(db,name,...filters));
}

export async function savePlan(uid:string,id:string,plan:Plan,version:number){
 const body=JSON.stringify(checkPlan(id,plan));
 if(body.length>60000)throw Error('Split the rate sheet into smaller periods.');
 const ref=doc(db,'analyticsPlans',id);
 await runTransaction(db,async tx=>{
  const old=await tx.get(ref);
  if((old.data()?.version??0)!==version)throw Error('This record changed. Refresh before saving again.');
  tx.set(ref,{by:uid,body,version:version+1,at:serverTimestamp()});
 });
}
export async function loadZicProducts(){
 const rows=await readReportRows(db,'inventoryViews',where('brandId','==','zic'));
 return new Set(rows.map(d=>d.id));
}
