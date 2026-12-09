'use client';
import {useEffect,useState} from 'react';
import {doc,onSnapshot,runTransaction,serverTimestamp} from './firestore';
import {db,requireUserId} from './firebase';
import {readArchiveCache,saveArchiveCache} from './ledger-cache';
import {changeCatalog,defaultRouteCatalog,type RouteCatalog,type CatalogChange} from './route-management';
export function useRouteManagement(scope:string){
 const [catalog,setCatalog]=useState(defaultRouteCatalog),[loaded,setLoaded]=useState(false),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
 useEffect(()=>{let active=true,unsubscribe=()=>{};setCatalog(defaultRouteCatalog());setLoaded(false);setError('');
  void (async()=>{const cached=await readArchiveCache<RouteCatalog>(scope,'route-management-v1').catch(()=>undefined);if(!active)return;if(cached){setCatalog(cached);setLoaded(true);}
   unsubscribe=onSnapshot(doc(db,'settings','routeManagement'),snapshot=>{if(!active)return;if(!snapshot.exists()&&snapshot.metadata.fromCache)return;const next=snapshot.exists()?snapshot.data().catalog as RouteCatalog:defaultRouteCatalog();setCatalog(next);setLoaded(true);setError('');void saveArchiveCache(scope,'route-management-v1',next).catch(()=>{});},()=>{if(active)setError('Routes and areas unavailable. Reconnect and retry.');});
  })();return()=>{active=false;unsubscribe();};
 },[scope,attempt]);
 async function save(change:CatalogChange){if(!navigator.onLine)throw Error('Connect to the internet to manage routes and areas.');const uid=requireUserId();await runTransaction(db,async transaction=>{const ref=doc(db,'settings','routeManagement'),snapshot=await transaction.get(ref);const current=snapshot.exists()?snapshot.data().catalog as RouteCatalog:defaultRouteCatalog();transaction.set(ref,{catalog:changeCatalog(current,change),updatedBy:uid,updatedAt:serverTimestamp()});});}
 return {catalog,loaded,error,retry:()=>setAttempt(n=>n+1),save};
}
