import {doc,serverTimestamp,type Firestore,type DocumentReference,type DocumentData} from './firestore';
import {numberKind,shortDocumentNumber} from './document-numbers';
import type {Entry} from './ledger';
export function appendNumberClaim(writer:{set:(ref:DocumentReference,data:DocumentData)=>unknown},database:Firestore,entry:Entry,uid:string){
 if(!entry.numberRangeId)return;const kind=numberKind(entry.type);
 if(entry.number!==shortDocumentNumber(kind,entry.numberSequence!)||!entry.numberDeviceId||!entry.createdName)throw Error('The document reference or recorder name is incomplete.');
 writer.set(doc(database,'numberClaims',entry.number),{entryId:entry.id,kind,rangeId:entry.numberRangeId,sequence:entry.numberSequence,deviceId:entry.numberDeviceId,createdBy:uid,createdName:entry.createdName,createdAt:serverTimestamp()});
}
