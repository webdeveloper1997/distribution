import {getAuth} from 'firebase/auth';
import {arrayUnion,collection,doc,runTransaction as rawTransaction,writeBatch as rawBatch,
 setDoc as rawSet,updateDoc as rawUpdate,deleteDoc as rawDelete,addDoc as rawAdd,serverTimestamp,
 type Firestore,type Transaction,type WriteBatch,type DocumentReference,type CollectionReference} from 'firebase/firestore';
import {BackupJournalPaths,trackBackupWrites} from './backup-journal';

const captureScopes=new WeakMap<Firestore,{uid:string;run:string}>();
export function registerCaptureScope(database:Firestore,location:{uid:string;run:string}){captureScopes.set(database,location);}

// Activated only together with validated capture rules and the initial baseline.
const enabled=process.env.NEXT_PUBLIC_INCREMENTAL_CAPTURE==='true';
function capture(database:Firestore,paths:BackupJournalPaths,writer:{set(ref:DocumentReference,data:Record<string,unknown>,options:{merge:boolean}):unknown}){
 if(!paths.size)return;
 const uid=getAuth(database.app).currentUser?.uid;
 if(!uid)throw Error('Sign in before recording a transaction.');
 const nonce=doc(collection(database,'backupActive')).id;
 const shard=new Date().toISOString().slice(0,10).replaceAll('-','');
 const names=paths.record(null).paths;
 const refs=names.map(path=>doc(database,path));
 const context=captureScopes.get(database);
 const scoped=context?.uid===uid&&paths.hasNonDeleteWrites&&names.every(path=>path.startsWith(`testWorkspaces/${uid}/runs/${context.run}/`));
 writer.set(doc(database,'backupDirty',uid+'~'+shard),{
  owner:uid,shard,paths:arrayUnion(...refs),nonce,committedAt:serverTimestamp()
 },{merge:true});
 writer.set(doc(database,'backupActive',uid),{shard,nonce,paths:refs,marker:doc(database,'backupDirty',uid+'~'+shard),committedAt:serverTimestamp(),...(scoped?{testRun:context!.run}:{})},{merge:false});
}
export const runTransaction=((database:Firestore,fn:(transaction:Transaction)=>Promise<unknown>,options?:Parameters<typeof rawTransaction>[2])=>{
 if(!enabled)return rawTransaction(database,fn,options);
 return rawTransaction(database,async transaction=>{
  const paths=new BackupJournalPaths();
  const result=await fn(trackBackupWrites(transaction,paths));
  capture(database,paths,transaction);
  return result;
 },options);
}) as typeof rawTransaction;
export const writeBatch=((database:Firestore)=>{
 if(!enabled)return rawBatch(database);
 const batch=rawBatch(database),paths=new BackupJournalPaths();
 let committed=false;
 return new Proxy(batch,{
  get(target,key,receiver){
   const value=Reflect.get(target,key,target);
   if(key==='commit')return ()=>{
    if(committed)return Promise.reject(Error('This batch has already been committed.'));
    committed=true;
    capture(database,paths,target);
    return target.commit();
   };
   if(typeof value!=='function')return value;
   if(!['set','update','delete'].includes(String(key)))return value.bind(target);
   return (...args:unknown[])=>{
    if(committed)throw Error('This batch has already been committed.');
    const ref=args[0] as DocumentReference;
    paths.add(ref.path,key as 'set'|'update'|'delete');
    const result=Reflect.apply(value,target,args);
    return result===target?receiver:result;
   };
  }
 }) as WriteBatch;
}) as typeof rawBatch;
export const setDoc=((...args:unknown[])=>{
 if(!enabled)return Reflect.apply(rawSet,undefined,args);
 const ref=args[0] as DocumentReference,batch=writeBatch(ref.firestore);
 Reflect.apply(batch.set,batch,args);return batch.commit();
}) as typeof rawSet;
export const updateDoc=((...args:unknown[])=>{
 if(!enabled)return Reflect.apply(rawUpdate,undefined,args);
 const ref=args[0] as DocumentReference,batch=writeBatch(ref.firestore);
 Reflect.apply(batch.update,batch,args);return batch.commit();
}) as typeof rawUpdate;
export const deleteDoc=((ref:DocumentReference)=>{
 if(!enabled)return rawDelete(ref);
 const batch=writeBatch(ref.firestore);batch.delete(ref);return batch.commit();
}) as typeof rawDelete;
export const addDoc=(async(ref:CollectionReference,data:unknown)=>{
 if(!enabled)return rawAdd(ref,data);
 const target=doc(ref);await setDoc(target,data);return target;
}) as typeof rawAdd;
