import {isReceipt,cashAccountName} from './cash-accounts';
import {isStaffCash,isLegacyStaffCash} from './staff-cash-effects';
import type {Entry,Retailer} from './ledger';
import {canonicalRetailerId} from './retailer-merge';
import {dsrExpenses,type Expense,type Handover} from './expenses';
import {dsrStaffCash} from './dsr-staff-cash';
import type {StaffTransfer} from './staff-transfers';
export function cashRequestsMatch(report:SettlementReport|null,entries:Entry[],expenses:Expense[],handovers:Handover[],transfers:StaffTransfer[]){
 if(!report?.cashRequests)return true;
 const expected=new Map(dsrStaffCash(report.date,entries,expenses,handovers,transfers).map(row=>[row.id,Math.max(0,row.remaining)]));
 for(const receipt of handovers)if(receipt.dsrRequestId&&(report.cashRequests[receipt.dsrRequestId]??0)>=receipt.amount)expected.set(receipt.staffId,(expected.get(receipt.staffId)??0)+receipt.amount);
 const recorded=new Map<string,number>();
 for(const [id,amount] of Object.entries(report.cashRequests)){const uid=id.slice((report.date+'-'+report.version+'-').length);recorded.set(uid,(recorded.get(uid)??0)+amount);}
 return [...new Set([...expected.keys(),...recorded.keys()])].every(uid=>(expected.get(uid)??0)===(recorded.get(uid)??0));
}
export type SettlementReport={date:string;entryVersions:Record<string,string>;expenseVersions:Record<string,string>;handoverIds:string[];cashRequests?:Record<string,number>;approvedBy:string;approvedName:string;approvedAt:unknown;version:number};
export function entryContent(e:Entry){return JSON.stringify([e.id,e.retailerId,e.type,e.amount,e.date,e.createdBy,e.createdName,e.createdAt,e.updatedAt,e.paymentAccount,e.cashCustody,e.discountPaisa,e.items,e.note,e.previousNote,e.baseNotes,...(e.type==='sale-return'?[e.returnInfo]:[])]);}
// Compact change stamps are display metadata; financial approval always compares
// the complete entryContent and rechecks it in its Firestore transaction.
export function changeStamp(text:string){let hash=0x6c62272e07bb014262b821756295c58dn;for(let i=0;i<text.length;i++){hash^=BigInt(text.charCodeAt(i));hash=BigInt.asUintN(128,hash*0x1000000000000000000013bn);}return hash.toString(16).padStart(32,'0');}
export function sameReviewedContent(current:Entry,expected:Entry){return entryContent(current)===entryContent(expected)||isLegacyStaffCash(expected)&&current.cashCustody==='staff'&&!!current.cashCustodyMigratedBy&&entryContent({...current,cashCustody:undefined})===entryContent(expected);}
export function entryStamp(e:Entry){return changeStamp(JSON.stringify([entryContent(e),e.status??'approved']));}
export function expenseStamp(e:Expense){return JSON.stringify([e.id,e.version,e.status]);}
export function settlementEntries(entries:Entry[],date:string,uid?:string){return entries.filter(e=>e.date===date&&(!uid||e.createdBy===uid)&&['sale-return','sale','cash-sale','recovery','adjustment','note-change'].includes(e.type)).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id));}
export function settlementTotals(entries:Entry[],expenses:Expense[]){expenses=dsrExpenses(expenses);const active=entries.filter(e=>e.status!=='cancelled');const total=(type:Entry['type'])=>active.filter(e=>e.type===type).reduce((n,e)=>n+e.amount,0);const receipts=active.filter(isReceipt);return {returns:total('sale-return'),creditSales:total('sale'),cashSales:total('cash-sale'),recoveries:total('recovery'),discounts:active.reduce((n,e)=>n+(e.discountPaisa??0),0),cash:receipts.filter(e=>e.paymentAccount==='cash').reduce((n,e)=>n+e.amount,0),staffCash:receipts.filter(isStaffCash).reduce((n,e)=>n+e.amount,0),online:receipts.filter(e=>e.paymentAccount&&e.paymentAccount!=='cash').reduce((n,e)=>({...n,[e.paymentAccount!]: (n[e.paymentAccount!]??0)+e.amount}),{} as Record<string,number>),unassigned:receipts.filter(e=>!e.paymentAccount).reduce((n,e)=>n+e.amount,0),expenses:expenses.filter(e=>e.status!=='cancelled').reduce((n,e)=>n+e.amount,0),pending:entries.filter(e=>e.status==='pending').length+expenses.filter(e=>e.status==='pending').length};}
export function reportMatches(report:SettlementReport|null,entries:Entry[],expenses:Expense[],handovers:Handover[]){expenses=dsrExpenses(expenses);return !!report&&JSON.stringify(Object.fromEntries(Object.entries(report.entryVersions).sort()))===JSON.stringify(Object.fromEntries(entries.map(e=>[e.id,entryStamp(e)]).sort()))&&JSON.stringify(Object.fromEntries(Object.entries(report.expenseVersions).sort()))===JSON.stringify(Object.fromEntries(expenses.map(e=>[e.id,expenseStamp(e)]).sort()))&&JSON.stringify([...report.handoverIds].sort())===JSON.stringify(handovers.filter(h=>report.handoverIds.includes(h.id)||!h.dsrRequestId||(report.cashRequests?.[h.dsrRequestId]??0)<h.amount).map(h=>h.id).sort());}

export function retailerDSREntries(entries:Entry[],directory:ReadonlyMap<string,Retailer>){
 return entries.filter(entry=>{const source=directory.get(entry.retailerId),root=directory.get(canonicalRetailerId(entry.retailerId,directory));return !!source&&!!root&&!root.deletedAt&&!source.accountType&&!root.accountType;});
}
export function onlineDSRReceipts(entries:Entry[],account:string){return entries.filter(e=>e.status!=='cancelled'&&isReceipt(e)&&e.paymentAccount===account&&account!=='cash');}
