import type {DailyReport} from './settlement-report';
import type {DSRCashRequest} from './dsr-cash-requests';
// Keep the approved sales/expense snapshot identical for every viewer. Receipt
// confirmation changes only cash awaiting receipt and cash already handed over.
export function withConfirmedCash(snapshot:DailyReport,requests:DSRCashRequest[]):DailyReport{
 const handovers=[...snapshot.handovers],forwardedIds=new Set(snapshot.forwardedRequestIds??[]);
 let received=0,forwarded=0;
 for(const r of requests){
  if(r.date!==snapshot.date||r.reportVersion!==snapshot.version)continue;
  const total=r.receivedAmount??(r.status==='received'?r.amount:0),accounted=handovers.filter(h=>h.dsrRequestId===r.id).reduce((sum,h)=>sum+h.amount,0),delta=Math.max(0,total-accounted);
  if(r.status==='forwarded'&&!forwardedIds.has(r.id)){forwardedIds.add(r.id);forwarded+=r.amount-total;}
  if(delta<=0)continue;
  received+=delta;
  handovers.push({id:'dsr-cash-'+r.id+'-summary-'+total,dsrRequestId:r.id,date:r.date,staffId:r.staffId,staffName:r.staffName,amount:delta,note:'Verified on DSR · '+r.date,createdBy:r.receivedBy??'',createdName:r.receivedName??'',createdAt:r.receivedAt});
 }
 return {...snapshot,...(forwardedIds.size?{forwardedRequestIds:[...forwardedIds]}:{}),handovers,cash:{...snapshot.cash,handedOver:snapshot.cash.handedOver+received,companyMovement:snapshot.cash.companyMovement+received,awaitingReceipt:Math.max(0,(snapshot.cash.awaitingReceipt??0)-received-forwarded)}};
}
