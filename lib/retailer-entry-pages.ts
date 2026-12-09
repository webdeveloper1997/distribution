import {where} from './firestore';
import {readAllPages} from './firestore-pages';
// Bounded parent batches respect the security-rule lookup limit. Each batch
// still uses complete cursor pages so privacy filtering cannot truncate totals.
export async function readRetailerEntries(ids:string[],active=()=>true){
 const unique=[...new Set(ids)],batches:string[][]=[];for(let i=0;i<unique.length;i+=8)batches.push(unique.slice(i,i+8));
 const rows:Awaited<ReturnType<typeof readAllPages>>=[];
 for(let i=0;i<batches.length;i+=3){const pages=await Promise.all(batches.slice(i,i+3).map(batch=>readAllPages('entries',[where('retailerId','in',batch)],active)));rows.push(...pages.flat());}
 return rows;
}
