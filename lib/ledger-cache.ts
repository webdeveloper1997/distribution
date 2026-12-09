import type {Entry,Retailer} from './ledger';
import type {AccountProfile} from './account-access';

export type CachedAccount={id:string;version:string;entries:Entry[]};
const databases=new Map<string,Promise<IDBDatabase>>();
function open(scope:string){
 if(!scope)throw Error('An authenticated cache scope is required.');
 let database=databases.get(scope);
 if(!database){database=new Promise<IDBDatabase>((resolve,reject)=>{
  const request=indexedDB.open('recovery-ledger-v2:'+encodeURIComponent(scope),1);
  request.onupgradeneeded=()=>{request.result.createObjectStore('accounts',{keyPath:'id'});request.result.createObjectStore('meta');request.result.createObjectStore('archives');};
  request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
 });databases.set(scope,database);}
 return database;
}
export async function readLedgerCache(scope:string):Promise<CachedAccount[]|null>{
 const db=await open(scope);return new Promise((resolve,reject)=>{
  const tx=db.transaction(['accounts','meta']);const complete=tx.objectStore('meta').get('complete');const accounts=tx.objectStore('accounts').getAll();
  tx.oncomplete=()=>resolve(complete.result===true?accounts.result:null);tx.onerror=()=>reject(tx.error);
 });
}
// The completeness marker and every account are committed together. A failed or
// interrupted bootstrap must never become a trusted, partial financial ledger.
export async function saveLedgerAccounts(scope:string,accounts:CachedAccount[],bootstrap=false){
 const db=await open(scope);await new Promise<void>((resolve,reject)=>{
  const tx=db.transaction(['accounts','meta'],'readwrite');const store=tx.objectStore('accounts');
  if(bootstrap){store.clear();tx.objectStore('meta').put(true,'complete');}
  for(const account of accounts)store.put(account);
  tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);tx.onerror=()=>reject(tx.error);
 });
}
export async function readRetailerCache(scope:string):Promise<Retailer[]|undefined>{
 const db=await open(scope);return new Promise((resolve,reject)=>{const tx=db.transaction('meta');const request=tx.objectStore('meta').get('retailers');tx.oncomplete=()=>resolve(request.result);tx.onerror=()=>reject(tx.error);});
}
export async function saveRetailerCache(scope:string,retailers:Retailer[]){
 const db=await open(scope);await new Promise<void>((resolve,reject)=>{const tx=db.transaction('meta','readwrite');tx.objectStore('meta').put(retailers,'retailers');tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});
}
export async function readArchiveCache<T>(scope:string,id:string):Promise<T|undefined>{
 const db=await open(scope);return new Promise((resolve,reject)=>{const tx=db.transaction('archives');const request=tx.objectStore('archives').get(id);tx.oncomplete=()=>resolve(request.result);tx.onerror=()=>reject(tx.error);});
}
export async function saveArchiveCache(scope:string,id:string,value:unknown){
 const db=await open(scope);await new Promise<void>((resolve,reject)=>{const tx=db.transaction('archives','readwrite');tx.objectStore('archives').put(value,id);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});
}

export async function readMemberCache(scope:string):Promise<AccountProfile|undefined>{
 const db=await open(scope);return new Promise((resolve,reject)=>{const tx=db.transaction('meta');const request=tx.objectStore('meta').get('member');tx.oncomplete=()=>resolve(request.result);tx.onerror=()=>reject(tx.error);});
}
export async function saveMemberCache(scope:string,profile:AccountProfile|null){
 const db=await open(scope);await new Promise<void>((resolve,reject)=>{const tx=db.transaction('meta','readwrite');if(profile)tx.objectStore('meta').put(profile,'member');else tx.objectStore('meta').delete('member');tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});
}
