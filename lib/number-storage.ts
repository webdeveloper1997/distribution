import {availableNumbers,numberKind,shortDocumentNumber,NumberingUnavailable,type NumberKind,type NumberRange,type NumberCursor,type AssignedNumber} from './document-numbers';
type Pool={ranges:NumberCursor[];pendingId?:string};
type Book={deviceId:string;invoice:Pool;recovery:Pool};
const databases=new Map<string,Promise<IDBDatabase>>();
function open(scope:string){
 if(!scope)throw Error('An authenticated numbering scope is required.');
 let pending=databases.get(scope);if(!pending){pending=new Promise((resolve,reject)=>{const request=indexedDB.open('recovery-document-numbers-v1:'+encodeURIComponent(scope),1);request.onupgradeneeded=()=>{request.result.createObjectStore('state');request.result.createObjectStore('assignments',{keyPath:'entryId'});};request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});databases.set(scope,pending);}return pending;
}
// IDB write transactions serialize allocation/consumption across every tab.
async function change<T>(scope:string,work:(book:Book,state:IDBObjectStore,assignments:IDBObjectStore,done:(result:T)=>void,fail:(reason:unknown)=>void)=>void){
 const db=await open(scope);return new Promise<T>((resolve,reject)=>{const tx=db.transaction(['state','assignments'],'readwrite'),state=tx.objectStore('state'),assignments=tx.objectStore('assignments'),request=state.get('book');let value:T,error:unknown;
  request.onsuccess=()=>{try{const book:Book=request.result??{deviceId:crypto.randomUUID(),invoice:{ranges:[]},recovery:{ranges:[]}};work(book,state,assignments,result=>{value=result;},reason=>{error=reason;tx.abort();});state.put(book,'book');}catch(reason){error=reason;tx.abort();}};
  tx.oncomplete=()=>resolve(value);tx.onabort=()=>reject(error??tx.error??Error('Could not save the document number.'));tx.onerror=()=>{error??=tx.error;};
 });
}
export function numberingState(scope:string){return change<{deviceId:string;invoice:number;recovery:number}>(scope,(book,_state,_assignments,done)=>done({deviceId:book.deviceId,invoice:availableNumbers(book.invoice.ranges),recovery:availableNumbers(book.recovery.ranges)}));}
export function beginNumberReservation(scope:string,kind:NumberKind){return change<{id:string;deviceId:string}>(scope,(book,_state,_assignments,done)=>{book[kind].pendingId??=crypto.randomUUID();done({id:book[kind].pendingId!,deviceId:book.deviceId});});}
export function installNumberRange(scope:string,range:NumberRange){return change<void>(scope,(book,_state,_assignments,done)=>{if(book.deviceId!==range.deviceId)throw Error('Device identity changed; reserve a fresh batch.');const pool=book[range.kind];if(!pool.ranges.some(r=>r.id===range.id))pool.ranges.push({...range,next:range.start});if(pool.pendingId===range.id)delete pool.pendingId;done(undefined);});}
export function takeDocumentNumber(scope:string,entryId:string,type:string,name:string):Promise<AssignedNumber>{
 const kind=numberKind(type);
 return change<AssignedNumber>(scope,(book,state,assignments,done,fail)=>{
  const saved=assignments.get(entryId);saved.onsuccess=()=>{try{
   if(saved.result){if(saved.result.kind!==kind)throw Error('This draft already has a different document type.');done(saved.result);return;}
   const range=book[kind].ranges.find(r=>r.next<=r.end);if(!range)throw new NumberingUnavailable();
   const sequence=range.next++,result:AssignedNumber={entryId,kind,number:shortDocumentNumber(kind,sequence),numberRangeId:range.id,numberSequence:sequence,numberDeviceId:book.deviceId,createdName:name};
   assignments.add(result);state.put(book,'book');done(result);
  }catch(reason){fail(reason);}};
 });
}
