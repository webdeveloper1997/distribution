// All business references pass through this boundary. Auth provisioning alone
// uses raw Firestore references; it must verify the real signed-in identity.
import {doc as rawDoc,collection as rawCollection,type Firestore} from 'firebase/firestore';
import {registerCaptureScope} from './backup-capture';
import {testPrefix,TEST_COLLECTIONS,type TestLocation} from './test-workspace-model';
export * from 'firebase/firestore';
const scopes=new WeakMap<Firestore,TestLocation>();
export function scopeTestDatabase(database:Firestore,location:TestLocation){
 const previous=scopes.get(database);
 if(previous&&(previous.uid!==location.uid||previous.run!==location.run))throw Error('Reload before switching test data.');
 scopes.set(database,location);
 registerCaptureScope(database,location);
}
export function isScopedTestDatabase(database:Firestore){return scopes.has(database);}
function scoped(args:unknown[]){
 const location=scopes.get(args[0] as Firestore);
 if(!location)return args;
 const parts=args.slice(1) as string[],path=parts.join('/');
 if(!TEST_COLLECTIONS.includes(path.split('/')[0] as typeof TEST_COLLECTIONS[number]))throw Error('This collection is not enabled in the test workspace.');
 return [args[0],testPrefix(location)+'/'+path];
}
// Keep Firebase's overloads, including doc(collectionRef) for generated IDs.
export const doc=((...args:unknown[])=>Reflect.apply(rawDoc,undefined,scoped(args))) as typeof rawDoc;
export const collection=((...args:unknown[])=>Reflect.apply(rawCollection,undefined,scoped(args))) as typeof rawCollection;
export {runTransaction,writeBatch,setDoc,updateDoc,deleteDoc,addDoc} from './backup-capture';
