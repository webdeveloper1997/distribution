import type {Firestore} from './firestore';
import {beginNumberReservation,installNumberRange,numberingState,takeDocumentNumber} from './number-storage';
import {reserveNumberRange} from './number-ranges';
import {NUMBER_REFILL_AT,numberKind,NumberingUnavailable,type NumberKind} from './document-numbers';
const active=new Map<string,Promise<void>>();
export async function refillDocumentNumbers(database:Firestore,uid:string,scope:string,kind?:NumberKind){
 if(typeof navigator!=='undefined'&&navigator.onLine===false)return;
 const kinds:NumberKind[]=kind?[kind]:['invoice','recovery'];
 for(const type of kinds){const key=scope+':'+type;let work=active.get(key);if(!work){work=(async()=>{const state=await numberingState(scope);if(state[type]>NUMBER_REFILL_AT)return;const pending=await beginNumberReservation(scope,type);const range=await reserveNumberRange(database,uid,type,pending.id,pending.deviceId);await installNumberRange(scope,range);})();active.set(key,work);void work.finally(()=>{if(active.get(key)===work)active.delete(key);}).catch(()=>{});}await work;}
}
export async function assignDocumentNumber(database:Firestore,uid:string,scope:string,entryId:string,type:string,name:string){
 try{const value=await takeDocumentNumber(scope,entryId,type,name);void refillDocumentNumbers(database,uid,scope,numberKind(type)).catch(()=>{});return value;}
 catch(error){if(!(error instanceof NumberingUnavailable))throw error;if(typeof navigator!=='undefined'&&navigator.onLine===false)throw error;let timer:ReturnType<typeof setTimeout>|undefined;try{await Promise.race([refillDocumentNumbers(database,uid,scope,numberKind(type)),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new NumberingUnavailable()),8000);})]);}finally{if(timer)clearTimeout(timer);}return takeDocumentNumber(scope,entryId,type,name);}
}
