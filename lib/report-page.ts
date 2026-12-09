import {collection,documentId,getDocs,limit,orderBy,query,startAfter,where,type QueryDocumentSnapshot} from './firestore';
import {db} from './firebase';
import {readDSR,type DSR} from './dsr';

export const REPORT_PAGE_SIZE=20;
export async function readReportPage(date:string,cursor?:QueryDocumentSnapshot){
 const snapshot=await getDocs(query(collection(db,'dailySalesReports'),...(date?[where('date','==',date)]:[]),orderBy('date','desc'),orderBy(documentId(),'desc'),...(cursor?[startAfter(cursor)]:[]),limit(REPORT_PAGE_SIZE)));
 return {reports:snapshot.docs.map(d=>readDSR(d.data(),d.id)).filter((r):r is DSR=>r!==null),cursor:snapshot.docs.at(-1),hasMore:snapshot.size===REPORT_PAGE_SIZE,cached:snapshot.metadata.fromCache};
}
