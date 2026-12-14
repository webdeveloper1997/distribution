import {addDays,creditLedger,daysBetween,type Entry,type Retailer} from './ledger';
import {moveCreditMonth} from './credit-terms';
import {accountIds} from './retailer-merge';

export const creditGrades=['good','medium','bad'] as const;
export type CreditGrade=(typeof creditGrades)[number];
export const creditGradeLabels={good:'Good',medium:'Medium',bad:'Bad'} as const;
export const creditGradeTags={good:'rating-best',medium:'rating-medium',bad:'rating-bad'} as const;
export const creditGradeTagIds=new Set<string>(Object.values(creditGradeTags));
export const creditGradePolicy=1;
export type CreditGradePublication={asOf:string;runId:string;grades:{[id:string]:CreditGrade}};
export type CreditGradeReview=ReturnType<typeof reviewRetailerCredit>;
export const isCreditGrade=(value:unknown):value is CreditGrade=>creditGrades.some(grade=>grade===value);
export const isActiveCreditRetailer=(r:Retailer)=>!r.deletedAt&&!r.mergedInto&&r.accountType!=='customer';

export function publishedRetailerGrade(r:Retailer,publication?:CreditGradePublication){
 const grade=publication?.grades[r.id];
 return publication?(isCreditGrade(grade)?grade:undefined):creditGrades.find(grade=>r.tagIds?.includes(creditGradeTags[grade]));
}

export function retailerWithCreditGrade(r:Retailer,publication?:CreditGradePublication):Retailer{
 if(!isActiveCreditRetailer(r))return r;
 const grade=publishedRetailerGrade(r,publication);
 return {...r,tagIds:[...(r.tagIds??[]).filter(id=>!creditGradeTagIds.has(id)),...(grade?[creditGradeTags[grade]]:[])]};
}

const material=1000000; // PKR 10,000
const ratio=(a:number,b:number)=>b>0?Math.min(1,a/b):0;
const monthCount=(dates:string[])=>new Set(dates.map(date=>date.slice(0,7))).size;

export function reviewRetailerCredit(retailer:Retailer,entries:Entry[],directory:ReadonlyMap<string,Retailer>,asOf:string){
 const recent=addDays(asOf,-90),sixMonths=moveCreditMonth(asOf,-6);
 const confirmed=entries.filter(e=>e.status!=='pending'&&e.status!=='cancelled'&&e.date<=asOf);
 const sales=confirmed.filter(e=>e.type==='sale'&&e.amount>0&&e.date>=sixMonths);
 const receipts=confirmed.filter(e=>e.type==='recovery'&&e.amount>0&&e.date>=sixMonths);
 const cashSales=confirmed.filter(e=>e.type==='cash-sale'&&e.amount>0&&e.date>=sixMonths);
 const lastPayment=receipts.reduce((latest,e)=>e.date>latest?e.date:latest,'');
 const paymentGap=lastPayment?daysBetween(lastPayment,asOf):null;
 let paid=0,paidOnTime=0,paidDaysLate=0,longPaid=0,longOnTime=0;
 const current=creditLedger(retailer,confirmed,asOf,directory,(saleDate,receiptDate,amount)=>{
  if(saleDate<sixMonths)return;
  // Allocation came from an actual recovery posted to this credit-sale lot.
  const due=moveCreditMonth(saleDate,1);
  const late=Math.max(0,daysBetween(due,receiptDate));
  longPaid+=amount;if(!late)longOnTime+=amount;
  if(receiptDate<recent)return;
  paid+=amount;paidDaysLate+=amount*late;
  if(!late)paidOnTime+=amount;
 });
 const lastMonth=addDays(asOf.slice(0,7)+'-01',-1);
 const previous=creditLedger(retailer,confirmed,lastMonth,directory);
 const priorMonthAge=creditLedger(retailer,confirmed,addDays(lastMonth.slice(0,7)+'-01',-1),directory);
 const exposure=Math.max(0,current.balance);
 const overdueShare=ratio(current.overdue,exposure);
 const seriouslyOverdueShare=ratio(current.overdue60,exposure);
 const agePoints=35*(1-(overdueShare*.45+seriouslyOverdueShare*.55));
 const trendStart=priorMonthAge.overdue30;
 const trendDelta=current.overdue30-trendStart;
 const trendPoints=current.overdue30===0?15:Math.max(0,Math.min(15,7.5-7.5*trendDelta/Math.max(material,trendStart)));
 const onTime=paid>0?paidOnTime/paid:null;
 const historyOnTime=longPaid>0?longOnTime/longPaid:null;
 const lateDays=paid>0?paidDaysLate/paid:null;
 const paymentPoints=onTime===null?(historyOnTime===null?0:40*historyOnTime*.6):40*(.7*onTime+.2*(historyOnTime??onTime)+.1*Math.max(0,1-(lateDays??0)/30));
 const saleMonths=monthCount(sales.map(e=>e.date));
 const recoveryMonths=monthCount(receipts.map(e=>e.date));
 const consistencyPoints=10*Math.min(1,recoveryMonths/3);
 const score=Math.round(paymentPoints+agePoints+trendPoints+consistencyPoints);
 const evidence=saleMonths>=2&&recoveryMonths>=2?'Established':'Limited';
 const bad=current.overdue60>=material&&seriouslyOverdueShare>=.35 ||
  current.overdue30>=2.5*material&&ratio(current.overdue30,exposure)>=.50&&(paymentGap??Infinity)>=60;
 const cashOnly=!sales.length&&exposure===0&&cashSales.length>=3&&monthCount(cashSales.map(e=>e.date))>=2;
 const sustained=previous.overdue30<material&&current.overdue30<material;
 const good=(score>=80&&evidence==='Established'&&sustained&&current.overdue60===0&&overdueShare<=.15)||cashOnly;
 const grade:CreditGrade=bad?'bad':good?'good':'medium';
 const reason=bad?'Material older arrears':cashOnly?'Repeat cash trade with no open balance':good?'Consistent repayment and low overdue exposure':evidence==='Limited'?'Limited repayment history':current.overdue30>=material?'Reduce older overdue balance':'Improve payment timing across billing cycles';
 return {grade,score,reason,evidence,balance:current.balance,overdue:current.overdue,overdue30:current.overdue30,overdue60:current.overdue60,overdue90:current.overdue90,estimatedOverdue:current.estimatedOverdue,onTime,lateDays,paymentGap};
}

export function reviewActiveRetailers(directory:Map<string,Retailer>,entries:Entry[],asOf:string){
 const byRetailer=new Map<string,Entry[]>();
 for(const e of entries){const rows=byRetailer.get(e.retailerId)??[];rows.push(e);byRetailer.set(e.retailerId,rows);}
 return [...directory.values()].filter(isActiveCreditRetailer).map(retailer=>{
  const lineage=[...accountIds(retailer,directory)].flatMap(id=>byRetailer.get(id)??[]);
  return {id:retailer.id,...reviewRetailerCredit(retailer,lineage,directory,asOf)};
 });
}
