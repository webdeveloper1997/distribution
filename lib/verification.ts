import {hasAdminPermissions} from './account-access';
import {paymentAccountId,isReceipt} from './cash-accounts';
import type {Entry} from './ledger';
export type ReviewStatus='pending'|'approved'|'cancelled';
export type BusinessRole=import('./account-access').AccountRole;
export function isPending(entry:Entry){return entry.status==='pending';}
export function isActive(entry:Entry){return entry.status!=='cancelled';}
export function canCorrect(entry:Entry,role:BusinessRole,uid:string){return !entry.walletReceipt&&role!=='accountant'&&!(entry.status==='pending'&&entry.createdRole==='accountant')&&!entry.offsetId&&!entry.returnLockId&&entry.status!=='cancelled'&&['recovery','sale','cash-sale','adjustment'].includes(entry.type)&&(hasAdminPermissions(role)||(entry.status==='pending'&&entry.createdBy===uid&&entry.type!=='adjustment'));}
export function submission(entry:Entry,role:BusinessRole,uid:string):Entry{
 if(!['admin','accountant','salesman','zic-salesperson'].includes(role))throw Error('A supported account role is required.');
 if(!['recovery','sale','cash-sale','adjustment','note-change'].includes(entry.type))throw Error('This entry type is no longer supported.');
 if(entry.paymentAccount!==undefined&&(!isReceipt(entry)||!paymentAccountId(entry.paymentAccount)))throw Error('Select a valid payment account.');
 if(entry.type==='adjustment'&&!hasAdminPermissions(role))throw Error('Only admins can create adjustments.');
 if(entry.type==='note-change'&&hasAdminPermissions(role))throw Error('Admins can edit retailer notes directly.');
 return {...entry,createdBy:uid,createdRole:role,status:role==='admin'?'approved':'pending'};
}
