import {cashAccountId,type CashAccountId} from './cash-accounts';
import {validBusinessDate} from './expenses';
export type FinanceGroup='family'|'bank';
export type FinanceKind='loan'|'investment'|'unclassified'|'murabaha';
export type FinanceAccount={id:string;group:FinanceGroup;direction:'payable'|'receivable';name:string;kind:FinanceKind;phone:string;instructions:string;reference:string;issueDate:string;maturityDate:string;days:number;principalPaisa:number;profitPaisa:number;totalDuePaisa:number;paidPaisa:number;outstandingPaisa:number;oldPrincipalPaisa:number|null;oldProfitPaisa:number|null;oldTotalPaisa:number|null;sourceJson:string;version:number;lastEntryId:string;createdBy:string;createdAt:unknown;updatedBy:string;updatedAt:unknown;revisions?:Record<string,unknown>[]};
export type FinanceEntry={id:string;financeId:string;kind:'opening'|'funding'|'increase'|'payment'|'collection';date:string;amount:number;account:CashAccountId|'';balanceAfter:number;note:string;createdBy:string;createdAt:unknown};
export function calendarDate(date:string){return /^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date+'T12:00:00Z'))&&new Date(date+'T12:00:00Z').toISOString().slice(0,10)===date;}
export function validateFinance(account:FinanceAccount){
 if(!['family','bank'].includes(account.group)||!['payable','receivable'].includes(account.direction)||!['loan','investment','unclassified','murabaha'].includes(account.kind)||!account.name.trim()||account.name.length>200||account.phone.length>40||account.instructions.length>1000||account.reference.length>200||account.sourceJson.length>16000)throw Error('Check the name, arrangement and contact details.');
 for(const n of [account.principalPaisa,account.profitPaisa,account.totalDuePaisa,account.paidPaisa,account.outstandingPaisa])if(!Number.isSafeInteger(n)||n<0||n>10000000000)throw Error('Use amounts from zero to Rs 100,000,000.');
 if(account.principalPaisa<1||account.totalDuePaisa!==account.principalPaisa+account.profitPaisa||account.outstandingPaisa!==account.totalDuePaisa-account.paidPaisa||!Number.isSafeInteger(account.days)||account.days<0||account.days>36500)throw Error('The principal, agreed profit and remaining amount do not reconcile.');
 if(account.issueDate&&!validBusinessDate(account.issueDate)||account.maturityDate&&!calendarDate(account.maturityDate)||account.issueDate&&account.maturityDate&&account.maturityDate<account.issueDate)throw Error('Check issuance and maturity dates.');
 for(const n of [account.oldPrincipalPaisa,account.oldProfitPaisa,account.oldTotalPaisa])if(n!==null&&(!Number.isSafeInteger(n)||n<0||n>10000000000))throw Error('Invalid old-sheet reference amount.');
 if(account.group==='bank'&&(account.direction!=='payable'||account.kind!=='murabaha'))throw Error('Albaraka facilities must be Murabaha payables.');return account;
}
export function financePayment(account:FinanceAccount,amount:number,source:CashAccountId|'',date:string,increase=false){
 if(increase){
  if(account.group!=='family'||account.direction!=='payable'||source!==''||!Number.isSafeInteger(amount)||amount<1||!validBusinessDate(date)||account.issueDate&&date<account.issueDate)throw Error('Choose a valid date and amount for a family payable.');
  const principalPaisa=account.principalPaisa+amount,totalDuePaisa=account.totalDuePaisa+amount,outstandingPaisa=account.outstandingPaisa+amount;
  validateFinance({...account,principalPaisa,totalDuePaisa,outstandingPaisa});
  return {kind:'increase' as const,delta:0,principalPaisa,totalDuePaisa,outstandingPaisa,paidPaisa:account.paidPaisa};
 }
 const balanceOnly=source===''&&account.group==='family'&&account.direction==='payable';
 if(!validBusinessDate(date)||account.issueDate&&date<account.issueDate||(!balanceOnly&&!cashAccountId(source))||!Number.isSafeInteger(amount)||amount<1||amount>account.outstandingPaisa)throw Error('Choose a valid date, account and amount within the remaining balance.');
 if(account.group==='bank'&&source!=='albaraka-ct')throw Error('Record the debit from the main Albaraka account.');
 return {kind:account.direction==='payable'?'payment' as const:'collection' as const,delta:balanceOnly?0:account.direction==='payable'?-amount:amount,outstandingPaisa:account.outstandingPaisa-amount,paidPaisa:account.paidPaisa+amount};
}
export function financeReference(account:FinanceAccount){try{const source=JSON.parse(account.sourceJson);return Array.isArray(source.oldRows)?source.oldRows as {issueDate:string;maturityDate:string;principalPaisa:number;profitPaisa:number;totalPaisa:number;note:string}[]:[];}catch{return [];}}
