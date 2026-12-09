'use client';
import {useEffect,useState} from 'react';
import {collection,onSnapshot,query,where} from './firestore';
import {db} from './firebase';
import {hasAdminPermissions} from './account-access';
import {readArchiveCache,saveArchiveCache} from './ledger-cache';
import type {Expense,StaffCash} from './expenses';
type Data={wallets:StaffCash[];expenses:Expense[]};
export function useStaffCashBalances(scope:string,role:string){
 const [data,setData]=useState<Data>({wallets:[],expenses:[]}),[loaded,setLoaded]=useState(false),[ready,setReady]=useState(false),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
 useEffect(()=>{let active=true;const stops:(()=>void)[]=[];setData({wallets:[],expenses:[]});setLoaded(false);setReady(false);setError('');if(!hasAdminPermissions(role))return;
  void(async()=>{const key='staff-cash-balances-v1',archive=await readArchiveCache<Data>(scope,key).catch(()=>undefined);let current=archive??{wallets:[],expenses:[]};const seen=new Set<string>();if(!active)return;if(archive){setData(current);setLoaded(true);}
   for(const [name,ref] of [['wallets',collection(db,'staffCashAccounts')],['expenses',query(collection(db,'expenses'),where('account','==','staff'),where('status','==','pending'))]] as const)stops.push(onSnapshot(ref,{includeMetadataChanges:true},snapshot=>{if(!active)return;if(snapshot.metadata.fromCache||snapshot.metadata.hasPendingWrites){seen.delete(name);setReady(false);return;}current={...current,[name]:snapshot.docs.map(d=>({...d.data(),id:d.id}))};seen.add(name);setData(current);if(seen.size===2){setLoaded(true);setReady(true);setError('');void saveArchiveCache(scope,key,current).catch(()=>{});}},()=>{if(active){setReady(false);setError('Could not load staff cash. Reconnect and retry.');}}));
  })();return()=>{active=false;stops.forEach(stop=>stop());};
 },[scope,role,attempt]);return {...data,loaded,ready,error,retry:()=>setAttempt(n=>n+1)};
}
