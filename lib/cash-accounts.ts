import {isStaffCash} from './staff-cash-effects';
import type {Entry} from './ledger';
export const CASH_ACCOUNTS=[{id:'cash',name:'Cash'},{id:'petty-cash',name:'Petty Cash'},{id:'muhammad-easypaisa',name:'Muhammad Easypaisa'},{id:'col-abdul-waheed-easypaisa',name:'Col Abdul Waheed EasyPaisa'},{id:'albaraka-ct',name:'Albaraka Chaudhary Traders'},{id:'albaraka-2',name:'Albaraka 2'}] as const;
export type CashAccountId=typeof CASH_ACCOUNTS[number]['id'];
export type PaymentAccountId=Exclude<CashAccountId,'petty-cash'>;
export type CashAccount={id:CashAccountId;balance:number;pending:number;openingSet?:boolean};
export type CashMovement={transferId?:string;eventId?:string;leg?:'before'|'after';direction?:'in'|'out';expenseId?:string;expenseVersion?:number;handoverId?:string;id:string;returnId?:string;kind:'staff-transfer'|'sale-return'|'transfer'|'opening'|'vendor-payment'|'expense'|'staff-handover'|'finance'|'deposit'|'withdrawal';financeId?:string;amount:number;from?:CashAccountId;to?:CashAccountId;account?:CashAccountId;date:string;note:string;createdBy:string;createdAt:unknown};
export const cashAccountName=(id?:string)=>id==='personal-wallet'?'My wallet':CASH_ACCOUNTS.find(account=>account.id===id)?.name??'Payment method not recorded';
export function cashAccountId(value:unknown):value is CashAccountId{return CASH_ACCOUNTS.some(account=>account.id===value);}
export function paymentAccountId(value:unknown):value is PaymentAccountId{return cashAccountId(value)&&value!=='petty-cash';}
export function isReceipt(entry:Pick<Entry,'type'>){return entry.type==='recovery'||entry.type==='cash-sale';}
export function receiptEffect(entry:Entry|null,id:CashAccountId){if(!entry||isStaffCash(entry)||!isReceipt(entry)||!paymentAccountId(entry.paymentAccount)||entry.paymentAccount!==id||entry.status==='cancelled')return {balance:0,pending:0};return entry.status==='pending'?{balance:0,pending:entry.amount}:{balance:entry.amount,pending:0};}
export function receiptDeltas(before:Entry|null,after:Entry){
 const ids=new Set<CashAccountId>();for(const entry of [before,after])if(entry&&!isStaffCash(entry)&&isReceipt(entry)&&paymentAccountId(entry.paymentAccount))ids.add(entry.paymentAccount);
 return [...ids].map(id=>{const old=receiptEffect(before,id),next=receiptEffect(after,id);return {id,balance:next.balance-old.balance,pending:next.pending-old.pending};});
}
export function validateTransfer(from:string,to:string,amount:number,balance:number){if(!cashAccountId(from)||!cashAccountId(to)||from===to)throw Error('Choose two different accounts.');if(!Number.isSafeInteger(amount)||amount<=0||amount>10000000000)throw Error('Enter a valid transfer amount.');if(amount>balance)throw Error('The source account has insufficient confirmed funds. Pending receipts cannot be transferred.');}
