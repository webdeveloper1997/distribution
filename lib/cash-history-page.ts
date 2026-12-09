import {collection,getDocs,query,or,where,orderBy,documentId,limit,startAfter,type Firestore,type QueryDocumentSnapshot} from './firestore';
import type {CashAccountId,CashMovement} from './cash-accounts';
export const CASH_HISTORY_PAGE_SIZE=30;
export async function readCashHistoryPage(database:Firestore,account:CashAccountId,cursor:QueryDocumentSnapshot|null=null){
 const snapshot=await getDocs(query(collection(database,'cashMovements'),or(where('from','==',account),where('to','==',account),where('account','==',account)),orderBy('createdAt','desc'),orderBy(documentId(),'desc'),...(cursor?[startAfter(cursor)]:[]),limit(CASH_HISTORY_PAGE_SIZE)));
 return {fromCache:snapshot.metadata.fromCache,rows:snapshot.docs.map(doc=>({...doc.data(),id:doc.id}) as CashMovement),cursor:snapshot.docs.at(-1)??cursor,hasMore:snapshot.size===CASH_HISTORY_PAGE_SIZE};
}
