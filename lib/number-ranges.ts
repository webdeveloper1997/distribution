import {doc,runTransaction,getDocFromServer,serverTimestamp,type Firestore} from './firestore';
import {NUMBER_START,NUMBER_BATCH_SIZE,NUMBER_LIMIT,recorderName,type NumberKind,type NumberRange} from './document-numbers';
export async function reserveNumberRange(database:Firestore,uid:string,kind:NumberKind,id:string,deviceId:string):Promise<NumberRange>{
 for(let attempt=0;attempt<8;attempt++){let expectedStart:number|undefined;try{return await runTransaction(database,async tx=>{
  const rangeRef=doc(database,'numberRanges',id),counterRef=doc(database,'numberCounters',kind);
  const [profile,existing]=await Promise.all([tx.get(doc(database,'users',uid)),tx.get(rangeRef)]);
  if(profile.data()?.active!==true)throw Error('An active account is required to reserve numbers.');
  if(existing.exists()){const saved={id,...existing.data()} as NumberRange;if(saved.ownerUid!==uid||saved.deviceId!==deviceId||saved.kind!==kind)throw Error('The reserved batch belongs to a different device.');return saved;}
  const counter=await tx.get(counterRef),start=counter.exists()?counter.data().next:NUMBER_START,end=start+NUMBER_BATCH_SIZE-1;
  expectedStart=start;
  if(!Number.isSafeInteger(start)||start<NUMBER_START||end>NUMBER_LIMIT)throw Error('The document numbering limit has been reached. Contact Muhammad.');
  const range:NumberRange={id,kind,start,end,deviceId,ownerUid:uid,ownerName:recorderName(profile.data() as {name:string;role:unknown})};const {id:_,...data}=range;
  tx.set(rangeRef,{...data,createdAt:serverTimestamp()});tx.set(counterRef,{next:end+1,lastRangeId:id,updatedAt:serverTimestamp()});return range;
 });}catch(error){if((error as {code?:string}).code!=='permission-denied'||expectedStart===undefined||attempt===7)throw error;const current=await getDocFromServer(doc(database,'numberCounters',kind));if((current.exists()?current.data().next:NUMBER_START)===expectedStart)throw error;}}throw Error('Number allocation is busy. Retry after syncing.');
}
