import {collection,query,where,or,and,type Firestore} from './firestore';
// Include the source day and the day custody was actually accepted (Karachi).
export function dsrTransferQuery(db:Firestore,date:string){
 const start=Date.parse(date+'T00:00:00+05:00');
 return query(collection(db,'staffCashTransfers'),or(where('date','==',date),and(where('receivedAt','>=',new Date(start)),where('receivedAt','<',new Date(start+86400000)))));
}
