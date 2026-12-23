import type {DailyReport} from './settlement-report';
import type {DSRCashRequest} from './dsr-cash-requests';
// Keep the approved sales/expense snapshot identical for every viewer. Receipt
// confirmation changes only cash awaiting receipt and cash already handed over.
export function withConfirmedCash(snapshot:DailyReport,requests:DSRCashRequest[]):DailyReport{
 const handovers=[...snapshot.handovers],forwardedIds=new Set(snapshot.forwardedRequestIds??[]),seen=new Set([...handovers.map(h=>h.dsrRequestId).filter(Boolean),...forwardedIds]);
 let received=0,forwarded=0;
 for(const r of requests){
  if(r.date!==snapshot.date||r.reportVersion!==snapshot.version||seen.has(r.id))continue;
  if(r.status==='forwarded'){seen.add(r.id);forwardedIds.add(r.id);forwarded+=r.amount;continue;}
  if(r.status!=='received')continue;
  seen.add(r.id);received+=r.amount;
  handovers.push({id:'dsr-cash-'+r.id,dsrRequestId:r.id,date:r.date,staffId:r.staffId,staffName:r.staffName,amount:r.amount,note:'Verified on DSR · '+r.date,createdBy:r.receivedBy??'',createdName:r.receivedName??'',createdAt:r.receivedAt});
 }
 return {...snapshot,...(forwardedIds.size?{forwardedRequestIds:[...forwardedIds]}:{}),handovers,cash:{...snapshot.cash,handedOver:snapshot.cash.handedOver+received,companyMovement:snapshot.cash.companyMovement+received,awaitingReceipt:Math.max(0,(snapshot.cash.awaitingReceipt??0)-received-forwarded)}};
}
