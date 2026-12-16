import {runTransaction,type Firestore,type Transaction} from './firestore';
// Approval and the original posting must commit together, including on transaction retries.
export function postTransaction<T>(outer:Transaction|undefined,db:Firestore,write:(tx:Transaction)=>Promise<T>){
 return outer?write(outer):runTransaction(db,write);
}
