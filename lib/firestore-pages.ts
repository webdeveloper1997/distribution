import {collection,documentId,getDocsFromServer,limit,orderBy,query,startAfter,type QueryConstraint,type QueryDocumentSnapshot} from './firestore';
import {db} from './firebase';
import {LEDGER_PAGE_SIZE} from './ledger-sync';

export async function readAllPages(name:string,constraints:QueryConstraint[]=[],isActive=()=>true){
 const documents:QueryDocumentSnapshot[]=[];let cursor:QueryDocumentSnapshot|undefined;
 do{
  if(!isActive())throw Error('Loading cancelled.');
  const page=await getDocsFromServer(query(collection(db,name),...constraints,orderBy(documentId()),...(cursor?[startAfter(cursor)]:[]),limit(LEDGER_PAGE_SIZE)));
  if(page.metadata.hasPendingWrites)throw Error('Wait for queued changes to sync, then retry.');
  documents.push(...page.docs);if(page.size<LEDGER_PAGE_SIZE)break;cursor=page.docs.at(-1);
 }while(cursor);
 return documents;
}
