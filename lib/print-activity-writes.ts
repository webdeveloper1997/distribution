import {doc,runTransaction,serverTimestamp,type Firestore} from './firestore';
import {samePrintEvent,type PrintEvent} from './printing/print-activity';
export async function savePrintEvent(db:Firestore,uid:string,event:PrintEvent){
 if(event.actorUid!==uid)throw Error('Print activity belongs to a different account.');
 await runTransaction(db,async tx=>{const ref=doc(db,'printEvents',event.id),existing=await tx.get(ref);if(existing.exists()){if(!samePrintEvent(existing.data(),event))throw Error('Print activity reference conflict.');return;}const {id,receivedAt,...fields}=event;tx.set(ref,{...fields,receivedAt:serverTimestamp()});});
}
