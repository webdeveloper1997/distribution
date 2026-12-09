import type {Entry} from './ledger';
export function isStaffCash(entry:Entry|null){return !!entry&&entry.cashCustody==='staff'&&entry.paymentAccount==='cash'&&(entry.type==='recovery'||entry.type==='cash-sale');}
export function staffReceiptEffect(entry:Entry|null,uid:string){if(!entry||!isStaffCash(entry)||entry.createdBy!==uid||entry.status==='cancelled')return {balance:0,pending:0};return entry.status==='pending'?{balance:0,pending:entry.amount}:{balance:entry.amount,pending:0};}

export function isLegacyStaffCash(entry:Entry){return entry.status==='pending'&&!entry.cashCustody&&entry.paymentAccount==='cash'&&(entry.type==='recovery'||entry.type==='cash-sale')&&(entry.createdRole==='salesman'||entry.createdRole==='zic-salesperson');}
