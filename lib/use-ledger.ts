'use client';
import {hasAdminPermissions} from './account-access';
import {visibleRetailers,visibleLedgerEntries} from './staff-visibility';
import {decodeEntry} from './entry-document';
import {useEffect,useState} from 'react';
import {collection,getDocsFromCache,onSnapshot,where,waitForPendingWrites} from './firestore';
import {db} from './firebase';
import {readAllPages} from './firestore-pages';
import {readRetailerEntries} from './retailer-entry-pages';
import {readLedgerCache,saveLedgerAccounts,readRetailerCache,saveRetailerCache} from './ledger-cache';
import {ledgerVersion,subscribeLedgerMutations} from './ledger-sync';
import {LedgerSynchronizer} from './ledger-synchronizer';
import type {Entry,Retailer} from './ledger';

export function useLedger(scope:string,role:string){
 const [retailers,setRetailers]=useState<Retailer[]>([]),[entries,setEntries]=useState<Entry[]>([]);
 const [loaded,setLoaded]=useState(false),[status,setStatus]=useState('Connecting'),[error,setError]=useState('');
 const [retry,setRetry]=useState(0);
 useEffect(()=>{
  const cacheScope=hasAdminPermissions(role)?scope:scope+':retailer-only-v2';
  let pending=false,cached=true,directoryReady=false;
  const engine:LedgerSynchronizer=new LedgerSynchronizer({
   readEntries:async id=>{await waitForPendingWrites(db);if(id||hasAdminPermissions(role))return(await readAllPages('entries',id?[where('retailerId','==',id)]:[],()=>engine.active)).map(d=>decodeEntry(d.data(),d.id));
    return(await readRetailerEntries(engine.retailers.map(r=>r.id),()=>engine.active)).map(d=>decodeEntry(d.data(),d.id));},
   save:async(records,bootstrap)=>{try{await saveLedgerAccounts(cacheScope,records,bootstrap);}catch{if(engine.active)setError('Device storage is unavailable. Keep this page open; the next visit will reload the ledger.');}},
   changed:rows=>setEntries(visibleLedgerEntries(rows,engine.retailers,role)),
   stateChanged:()=>{if(!engine.active)return;setLoaded(engine.complete&&directoryReady);setStatus(pending?'Saved on device · syncing':cached?'Device cache · connecting':engine.failed?'Sync incomplete · retry':engine.busy?'Updating ledger…':'All changes synced');},
   failed:e=>setError('Could not synchronize the full ledger: '+(e instanceof Error?e.message:'Please reconnect and retry.')),
   online:()=>navigator.onLine,pending:()=>pending,
  });
  let unsubscribe=()=>{};
  const unsubscribeMutations=subscribeLedgerMutations(m=>{
   if(m.rollback){engine.optimistic.delete(m.entry.id);if(m.previous)engine.optimistic.set(m.previous.id,m.previous);}else engine.optimistic.set(m.entry.id,m.entry);
   engine.publish();
  });
  const online=()=>{void engine.sync();};window.addEventListener('online',online);
  void (async()=>{
   // Migrate only a complete, locally saved ledger, filtering customer/unknown
   // accounts before it can be restored or rendered. No queued writes are cleared.
   if(!hasAdminPermissions(role))try{if(!await readLedgerCache(cacheScope)){const [oldDirectory,oldAccounts]=await Promise.all([readRetailerCache(scope),readLedgerCache(scope)]);if(oldDirectory&&oldAccounts){const allowed=visibleRetailers(oldDirectory,role),ids=new Set(allowed.map(r=>r.id));await saveRetailerCache(cacheScope,allowed);await saveLedgerAccounts(cacheScope,oldAccounts.filter(a=>ids.has(a.id)).map(a=>({...a,entries:a.entries.filter(e=>e.retailerId===a.id)})),true);}}}catch{/* Online sync can rebuild an unavailable archive. */}
   try{const saved=await readLedgerCache(cacheScope);if(!engine.active)return;if(saved)engine.restore(saved);}catch{/* Never trust partial Firestore history as a complete ledger. */}
   try{const local=await getDocsFromCache(collection(db,'entries'));if(!engine.active)return;for(const d of local.docs)if(d.metadata.hasPendingWrites)engine.optimistic.set(d.id,decodeEntry(d.data(),d.id));}catch{}
   try{const saved=await readRetailerCache(cacheScope);if(!engine.active)return;if(saved){engine.retailers=visibleRetailers(saved,role);directoryReady=true;setRetailers(engine.retailers);}}catch{}
   if(!engine.active)return;engine.publish();
   unsubscribe=onSnapshot(collection(db,'retailers'),{includeMetadataChanges:true},snapshot=>{
    if(!engine.active)return;
    const incoming=visibleRetailers(snapshot.docs.map(d=>({...d.data(),id:d.id}) as Retailer),role);
    if(snapshot.metadata.fromCache){const merged=new Map(engine.retailers.map(r=>[r.id,r]));for(const retailer of incoming)merged.set(retailer.id,retailer);engine.retailers=[...merged.values()];}
    else{engine.retailers=incoming;directoryReady=true;void saveRetailerCache(cacheScope,incoming).catch(()=>{});}
    setRetailers(engine.retailers);pending=snapshot.metadata.hasPendingWrites;cached=snapshot.metadata.fromCache;
    if(!cached){engine.serverSeen=true;for(const d of snapshot.docs)if(!d.metadata.hasPendingWrites)engine.versions.set(d.id,ledgerVersion(d.data().ledgerUpdatedAt));}
    engine.publish();void engine.sync();
   },e=>{if(engine.active){setError(e.message);setStatus('Sync incomplete · retry');}});
  })();
  return()=>{engine.dispose();unsubscribe();unsubscribeMutations();window.removeEventListener('online',online);};
 },[retry,scope,role]);
 return {retailers:visibleRetailers(retailers,role),entries:visibleLedgerEntries(entries,retailers,role),loaded,status,error,setError,retrySync:()=>{setError('');setRetry(n=>n+1);}};
}
