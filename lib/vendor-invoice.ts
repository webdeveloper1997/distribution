import type {Entry,Retailer} from './ledger';
import {money} from './ledger';
import {cashAccountName} from './cash-accounts';
import type {TradeLine} from './stock-trade';
import type {ReceiptPresentation} from './receipt-image';
export type VendorReceiptRecord={kind:'purchase'|'payment';number:string;date:string;amount:number;items:TradeLine[];payment:string;account:string;note:string;balanceAfter:number;advanceAppliedPaisa?:number;createdName?:string};
// Display adapter only: never posts a customer sale or changes vendor accounting.
export function vendorInvoiceModel(row:VendorReceiptRecord,name:string){
 const before=row.balanceAfter-(row.payment==='cash'?0:row.amount);
 const entry:Entry={id:'vendor-'+row.number,retailerId:'vendor',type:'sale',goodsDelivered:'Stock purchase',amount:row.amount,date:row.date,number:row.number,items:row.items,note:row.note,dueDate:'',createdAt:'',createdName:row.createdName,balanceAfter:row.balanceAfter,status:'approved'};
 const party:Retailer={id:'vendor',name,area:'',phone:'',location:'',opening:[0,0,0,0],asOf:row.date};
 const presentation:ReceiptPresentation={hideRecorder:!row.createdName,heading:'STOCK PURCHASE',title:'PURCHASE INVOICE',partyLabel:'PURCHASED FROM',totalLabel:'Purchase total',balanceLabel:row.balanceAfter<0?'ADVANCE REMAINING':'REMAINING PAYABLE',footer:'Purchase copy',previousBalance:Math.abs(before),previousBalanceLabel:before<0?'Previous advance':'Previous payable',paymentSummary:[row.payment==='cash'?'Paid from '+cashAccountName(row.account):row.payment==='advance'?'Vendor advance applied':'Credit purchase',row.advanceAppliedPaisa?'Advance applied · Rs '+money(row.advanceAppliedPaisa):'',row.note?'Reference: '+row.note:''].filter(Boolean).join('\n')};
 return {entry,party,presentation};
}
