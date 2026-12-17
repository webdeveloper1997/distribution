import {collection,documentId,limit,orderBy,query,where,type Firestore} from './firestore';
export function staffTransferQueries(db:Firestore,uid:string,manage:boolean,count:number,sampleRecipient?:string){
 const ref=collection(db,'staffCashTransfers');
 if(manage)return [query(ref,orderBy('createdAt','desc'),limit(count))];
 // Each equality query uses its field's built-in descending index, including
 // the matching descending document-ID tie-breaker. Merge both bounded pages.
 const personal=['senderId','recipientId'].map(field=>query(ref,where(field,'==',uid),orderBy(field,'desc'),orderBy(documentId(),'desc'),limit(count)));
 return sampleRecipient?[...personal,query(ref,where('recipientId','==',sampleRecipient),orderBy('recipientId','desc'),orderBy(documentId(),'desc'),limit(count))]:personal;
}
