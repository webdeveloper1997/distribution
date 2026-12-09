import type {Entry} from './ledger';

export const LEDGER_PAGE_SIZE=200;
export const DISPLAY_PAGE_SIZE=25;
export function ledgerVersion(value:unknown):string{
 if(value&&typeof value==='object'&&'seconds' in value&&'nanoseconds' in value)return `${value.seconds}:${value.nanoseconds}`;
 return typeof value==='string'?value:'legacy';
}
export function upsertEntry(entries:Entry[],entry:Entry){return [...entries.filter(e=>e.id!==entry.id),entry];}
type Mutation={entry:Entry;previous?:Entry;rollback?:boolean};
const subscribers=new Set<(mutation:Mutation)=>void>();
export function publishLedgerMutation(mutation:Mutation){for(const subscriber of subscribers)subscriber(mutation);}
export function subscribeLedgerMutations(subscriber:(mutation:Mutation)=>void){subscribers.add(subscriber);return()=>{subscribers.delete(subscriber);};}
