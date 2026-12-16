'use client';
import {useEffect,useState} from 'react';
import {collection,onSnapshot,query,where} from './firestore';
import {db} from './firebase';
import {hasAdminPermissions} from './account-access';
import {readArchiveCache,saveArchiveCache} from './ledger-cache';
import type {FinanceAccount,FinanceGroup} from './financing';
export function useFinancing(scope:string,role:string,group:FinanceGroup){
 const [accounts,setAccounts]=useState<FinanceAccount[]>([]),[loaded,setLoaded]=useState(false),[ready,setReady]=useState(false),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
 useEffect(()=>{let active=true,stop=()=>{};setAccounts([]);setLoaded(false);setReady(false);setError('');if(!hasAdminPermissions(role)||(group==='family'&&role!=='admin'))return;
  void(async()=>{const key='financing-v1:'+group,saved=await readArchiveCache<FinanceAccount[]>(scope,key).catch(()=>undefined);if(!active)return;if(saved){setAccounts(saved);setLoaded(true);}stop=onSnapshot(query(collection(db,'financeAccounts'),where('group','==',group)),{includeMetadataChanges:true},snapshot=>{if(!active)return;if(snapshot.metadata.fromCache||snapshot.metadata.hasPendingWrites){setReady(false);return;}const rows=snapshot.docs.map(d=>({...d.data(),id:d.id}) as FinanceAccount);setAccounts(rows);setLoaded(true);setReady(true);setError('');void saveArchiveCache(scope,key,rows).catch(()=>{});},()=>{if(active){setReady(false);setError('Could not load these balances. Reconnect and retry.');}});})();return()=>{active=false;stop();};
 },[scope,role,group,attempt]);return {accounts:hasAdminPermissions(role)?accounts:[],loaded,ready,error,retry:()=>setAttempt(n=>n+1)};
}
