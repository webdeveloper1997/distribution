import type {StaffTransfer} from './staff-transfers';
import {formatUnitPrice} from './price-input';
import {itemSalesSummary,dsrItemName,type ItemSalesSummary} from './dsr-item-sales';
import {confirmedLedger,type Entry,type Retailer} from './ledger';
import {canonicalRetailerId} from './retailer-merge';
import {entryAuthor,type StaffMember} from './staff-directory';
import {cashAccountName,isReceipt} from './cash-accounts';
import {isStaffCash} from './staff-cash-effects';
import {retailerDSREntries,reportMatches,cashRequestsMatch,settlementEntries,settlementTotals,type SettlementReport} from './settlement';
import {dsrExpenses,type Expense,type Handover} from './expenses';
export type ReportRecord={id:string;reference:string;kind:string;author:string;amount:number;discount:number;payment:string;goods:string[];note:string};
export type ReportAccount={id:string;name:string;customer:boolean;opening:number;balance:number;credit:number;cashSales:number;recoveries:number;cash:number;online:number;records:ReportRecord[]};
export type ReportWalletTransfer={id:string;recipient:string;amount:number;account?:string;verified:boolean};
export function reportWalletTransfers(date:string,transfers:StaffTransfer[]):ReportWalletTransfer[]{
 return transfers.filter(t=>t.date===date&&t.status==='received'&&t.recipientKind==='staff'&&!!t.walletAmount)
  .map(t=>({id:t.id,recipient:t.recipientName,amount:t.walletAmount!,account:t.walletDeposit??t.walletRequestedAccount??undefined,verified:!!t.walletDeposit}))
  .sort((a,b)=>a.id.localeCompare(b.id));
}
export type DailyReport={forwardedRequestIds?:string[];walletTransfers?:ReportWalletTransfer[];itemSales?:ItemSalesSummary;date:string;version:number;approvedName:string;approvedAt:string;accounts:ReportAccount[];totals:ReturnType<typeof settlementTotals>;expenses:Expense[];handovers:Handover[];cash:{staffExpenses:number;companyExpenses:number;directReceipts:number;handedOver:number;awaitingReceipt?:number;netCollected:number;companyMovement:number};channels:{id:string;name:string;received:number;expenses:number;refunds?:number;net:number}[]};
const labels:Record<string,string>={'sale-return':'Sale return',sale:'Credit sale','cash-sale':'Cash sale',recovery:'Recovery',adjustment:'Adjustment','note-change':'Note change'};
function stamp(value:unknown){if(value&&typeof value==='object'&&'seconds' in value)return new Date(Number(value.seconds)*1000).toISOString();return typeof value==='string'?value:'';}
// Pure accounting projection. Exporters receive no database references or costs.
export function makeDailyReport(report:SettlementReport,entries:Entry[],directory:ReadonlyMap<string,Retailer>,expenses:Expense[],handovers:Handover[],staff:StaffMember[],transfers:StaffTransfer[]=[]):DailyReport{
 if(entries.some(e=>e.date===report.date&&(!directory.has(e.retailerId)||!directory.has(canonicalRetailerId(e.retailerId,directory)))))throw Error('An account is missing. Wait for the complete ledger to sync.');
 expenses=dsrExpenses(expenses);
 const day=settlementEntries(retailerDSREntries(entries,directory),report.date);
 if((!reportMatches(report,day,expenses,handovers)||!cashRequestsMatch(report,day,expenses,handovers,transfers))||day.some(e=>e.status==='pending')||expenses.some(e=>e.status==='pending')||expenses.some(e=>e.date!==report.date)||handovers.some(h=>h.date!==report.date))throw Error('This DSR changed. Review and approve it again before sharing.');
 const groups=new Map<string,ReportAccount>(),history=entries.filter(e=>e.date<=report.date),before=entries.filter(e=>e.date<report.date);
 for(const entry of day.filter(e=>e.status!=='cancelled')){
  if(entry.itemsInvalid)throw Error('Correct invalid product details before exporting the DSR.');
  const id=canonicalRetailerId(entry.retailerId,directory),account=directory.get(id);if(!account)throw Error('An account is missing. Wait for the complete ledger to sync.');
  let row=groups.get(id);if(!row){row={id,name:account.name,customer:account.accountType==='customer',opening:confirmedLedger(account,before,report.date,directory).balance,balance:confirmedLedger(account,history,report.date,directory).balance,credit:0,cashSales:0,recoveries:0,cash:0,online:0,records:[]};groups.set(id,row);}
  if(entry.type==='sale')row.credit+=entry.amount;if(entry.type==='sale-return')row.credit-=entry.amount;if(entry.type==='cash-sale')row.cashSales+=entry.amount;if(entry.type==='recovery')row.recoveries+=entry.amount;
  if(isReceipt(entry)&&entry.paymentAccount==='cash')row.cash+=entry.amount;else if(isReceipt(entry)&&entry.paymentAccount)row.online+=entry.amount;
  const goods=entry.returnInfo?[`${entry.returnInfo.productName} · ${entry.returnInfo.quantityPieces} pieces returned · Rs ${entry.amount/100} · ${entry.returnInfo.settlement==='credit'?'Account credit':'Refund · '+cashAccountName(entry.returnInfo.refundAccount)}`]:entry.items?.map(item=>`${dsrItemName(item)}\n${item.quantityPieces} ${item.quantityPieces===1?'piece':'pieces'} · ${formatUnitPrice(item,1,item.priceBasis==='carton'?item.piecesPerCarton:1).replace(/\.00$/,'')} PKR/pc`)??(entry.goodsDelivered?[entry.goodsDelivered]:[]);
  row.records.push({id:entry.id,reference:entry.number??'Earlier entry',kind:labels[entry.type]??entry.type,author:entryAuthor(entry,staff),amount:entry.amount,discount:entry.discountPaisa??0,payment:isReceipt(entry)?cashAccountName(entry.walletReceipt?'personal-wallet':entry.paymentAccount):'',goods,note:entry.type==='note-change'?entry.note:entry.type==='adjustment'?entry.note:''});
 }
 const activeExpenses=expenses.filter(e=>e.status!=='cancelled'),totals=settlementTotals(day,expenses),staffExpenses=activeExpenses.filter(e=>e.account==='staff').reduce((n,e)=>n+e.amount,0),companyExpenses=activeExpenses.filter(e=>e.account==='cash').reduce((n,e)=>n+e.amount,0),handedOver=handovers.reduce((n,h)=>n+h.amount,0),directReceipts=day.filter(e=>e.status!=='cancelled'&&isReceipt(e)&&e.paymentAccount==='cash'&&!isStaffCash(e)).reduce((n,e)=>n+e.amount,0);
 const channels=[...new Set([...Object.keys(totals.online),...day.filter(e=>e.status==='approved'&&e.returnInfo?.settlement==='refund'&&e.returnInfo.refundAccount!=='cash').map(e=>e.returnInfo!.refundAccount),...activeExpenses.filter(e=>!['cash','staff'].includes(e.account)).map(e=>e.account)])].sort().map(id=>{const paid=activeExpenses.filter(e=>e.account===id).reduce((n,e)=>n+e.amount,0);const refunds=day.filter(e=>e.status==='approved'&&e.returnInfo?.settlement==='refund'&&e.returnInfo.refundAccount===id).reduce((n,e)=>n+e.amount,0);return {id,name:cashAccountName(id),...(refunds?{refunds}:{}),received:totals.online[id]??0,expenses:paid,net:(totals.online[id]??0)-paid-refunds};});
 const itemSales=itemSalesSummary(day);if(itemSales.items.reduce((sum,row)=>sum+row.netSalesPaisa,0)+itemSales.unitemizedSalesPaisa-itemSales.unitemizedReturnPaisa!==totals.creditSales+totals.cashSales-totals.returns)throw Error('Item sales do not reconcile with the DSR.');
 return {itemSales,walletTransfers:reportWalletTransfers(report.date,transfers),date:report.date,version:report.version,approvedName:report.approvedName,approvedAt:stamp(report.approvedAt),accounts:[...groups.values()],totals,expenses:activeExpenses,handovers,cash:{staffExpenses,companyExpenses,directReceipts,handedOver,awaitingReceipt:Object.entries(report.cashRequests??{}).reduce((total,[id,amount])=>total+Math.max(0,amount-handovers.filter(h=>h.dsrRequestId===id).reduce((sum,h)=>sum+h.amount,0)),0),netCollected:totals.cash-staffExpenses-companyExpenses,companyMovement:directReceipts+handedOver-companyExpenses-day.filter(e=>e.status==='approved'&&e.returnInfo?.settlement==='refund'&&e.returnInfo.refundAccount==='cash').reduce((n,e)=>n+e.amount,0)},channels};
}
