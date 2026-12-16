import type {DailyReport} from './settlement-report';
import type {DSRCashRequest} from './dsr-cash-requests';
// Keep the approved sales/expense snapshot identical for every viewer. Receipt
// confirmation changes only cash awaiting receipt and cash already handed over.
export function withConfirmedCash(snapshot:DailyReport,requests:DSRCashRequest[]):DailyReport{
 const handovers=[...snapshot.handovers],seen=new Set(handovers.map(h=>h.dsrRequestId).filter(Boolean));
 let received=0;
 for(const r of requests){
  if(r.date!==snapshot.date||r.reportVersion!==snapshot.version||r.status!=='received'||seen.has(r.id))continue;
  seen.add(r.id);received+=r.amount;
  handovers.push({id:'dsr-cash-'+r.id,dsrRequestId:r.id,date:r.date,staffId:r.staffId,staffName:r.staffName,amount:r.amount,note:'Verified on DSR · '+r.date,createdBy:r.receivedBy??'',createdName:r.receivedName??'',createdAt:r.receivedAt});
 }
 return {...snapshot,handovers,cash:{...snapshot.cash,handedOver:snapshot.cash.handedOver+received,companyMovement:snapshot.cash.companyMovement+received,awaitingReceipt:Math.max(0,(snapshot.cash.awaitingReceipt??0)-received)}};
}
