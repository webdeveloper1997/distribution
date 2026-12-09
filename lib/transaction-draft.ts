import {validSplitDraft,type RecoverySplit} from './recovery-split';
import {accountStorageKey} from './account-access';
import {makeTradeLine,type TradeLine} from './stock-trade';
export type TransactionDraft={splitRecovery?:RecoverySplit;discount?:string;id:string;amount:string;date:string;paymentAccount:string;items:TradeLine[]};
const key=(scope:string,retailerId:string,type:string)=>accountStorageKey(scope,'transaction-draft-v1:'+retailerId+':'+type);
export function readTransactionDraft(scope:string,retailerId:string,type:string):TransactionDraft|null{
 if(typeof localStorage==='undefined')return null;
 try{const raw=JSON.parse(localStorage.getItem(key(scope,retailerId,type))??'null');return raw&&typeof raw.id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(raw.id)&&(raw.splitRecovery===undefined||validSplitDraft(raw.splitRecovery))&&(raw.discount===undefined||typeof raw.discount==='string')&&typeof raw.amount==='string'&&typeof raw.date==='string'&&typeof raw.paymentAccount==='string'&&Array.isArray(raw.items)&&raw.items.length<=8?{...raw,items:raw.items.map(makeTradeLine)}:null;}catch{return null;}
}
export function saveTransactionDraft(scope:string,retailerId:string,type:string,draft:TransactionDraft){localStorage.setItem(key(scope,retailerId,type),JSON.stringify(draft));}
export function clearTransactionDraft(scope:string,retailerId:string,type:string){localStorage.removeItem(key(scope,retailerId,type));}
