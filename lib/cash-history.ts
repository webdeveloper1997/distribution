import {isStaffCash} from './staff-cash-effects';
import {receiptEffect,isReceipt,type CashAccountId,type CashMovement} from './cash-accounts';
import type {Entry} from './ledger';
export type CashHistoryEvent={key:string;time:number;receipt?:Entry;movement?:CashMovement};
export function cashHistoryTime(value:unknown,date:string){
 if(typeof value==='string'){const time=Date.parse(value);if(Number.isFinite(time))return time;}
 if(value&&typeof value==='object'&&'seconds' in value&&typeof value.seconds==='number')return value.seconds*1000+Number('nanoseconds' in value?value.nanoseconds:0)/1000000;
 const fallback=Date.parse(date+'T12:00:00+05:00');return Number.isFinite(fallback)?fallback:0;
}
export function cashHistoryEvents(account:CashAccountId,movements:CashMovement[],entries:Entry[],hasMoreMovements:boolean){
 const scoped=movements.filter(row=>row.account===account||row.from===account||row.to===account);
 // Do not surface older payments ahead of transfers on an unloaded server page.
 const cutoff=hasMoreMovements&&scoped.length?Math.min(...scoped.map(row=>cashHistoryTime(row.createdAt,row.date))):-Infinity;
 const events:CashHistoryEvent[]=scoped.map(movement=>({key:'movement:'+movement.id,time:cashHistoryTime(movement.createdAt,movement.date),movement}));
 for(const receipt of entries)if(!isStaffCash(receipt)&&isReceipt(receipt)&&receipt.paymentAccount===account){const time=cashHistoryTime(receipt.createdAt,receipt.date);if(time>=cutoff)events.push({key:'receipt:'+receipt.id,time,receipt});}
 return events.sort((a,b)=>b.time-a.time||(a.key===b.key?0:a.key>b.key?-1:1));
}

export function cashMovementEffect(account:CashAccountId,movement:CashMovement){
 if(movement.account!==account&&movement.from!==account&&movement.to!==account)return 0;
 const outgoing=movement.kind==='expense'||movement.kind==='finance'||movement.kind==='staff-transfer'?movement.direction==='out':
  movement.kind==='sale-return'||movement.kind==='withdrawal'||(movement.kind==='transfer'||movement.kind==='vendor-payment')&&movement.from===account;
 return (outgoing?-1:1)*movement.amount;
}
// Pages are a newest-first prefix, so walking back from the account total
// preserves every displayed balance without fetching older movement pages.
export function cashRunningBalances(account:CashAccountId,events:CashHistoryEvent[],current:{balance:number;pending:number}){
 let balance=current.balance+current.pending,pending=current.pending;
 const balances=new Map<string,import('./retailer-running-balance').RunningBalance>();
 for(const event of events){
  balances.set(event.key,{balance,pending:pending!==0});
  if(event.receipt){
   const effect=receiptEffect(event.receipt,account);
   balance-=effect.balance+effect.pending;pending-=effect.pending;
  }else if(event.movement)balance-=cashMovementEffect(account,event.movement);
 }
 return balances;
}
