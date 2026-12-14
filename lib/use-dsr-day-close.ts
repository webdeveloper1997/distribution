'use client';
import {useEffect,useState} from 'react';
import {collection,doc,limit,onSnapshot,orderBy,query} from './firestore';
import {db} from './firebase';
import type {DSRDayClose} from './dsr-day-close';

export function useDSRDayClose(scope:string,date:string,enabled:boolean){
 const [state,setState]=useState<{scope:string;date:string;item:DSRDayClose|null;ready:boolean;error:string}|null>(null);
 const [attempt,retry]=useState(0);
 useEffect(()=>{
  if(!enabled)return;
  return onSnapshot(doc(db,'dsrDayClosures',date),{includeMetadataChanges:true},s=>{
   setState({scope,date,item:s.exists()?s.data() as DSRDayClose:null,ready:!s.metadata.fromCache&&!s.metadata.hasPendingWrites,error:''});
  },()=>setState({scope,date,item:null,ready:false,error:'Could not load the day’s closing status.'}));
 },[scope,date,enabled,attempt]);
 const current=enabled&&state?.scope===scope&&state.date===date?state:null;
 return {item:current?.item??null,ready:current?.ready??false,error:current?.error??'',retry:()=>retry(n=>n+1)};
}

export function useDSRCloseNotices(scope:string,enabled:boolean){
 const [state,setState]=useState<{scope:string;items:DSRDayClose[]} | null>(null);
 useEffect(()=>{
  if(!enabled)return;
  return onSnapshot(query(collection(db,'dsrDayClosures'),orderBy('closedAt','desc'),limit(5)),s=>{
   setState({scope,items:s.docs.map(row=>row.data() as DSRDayClose)});
  },()=>setState(null));
 },[scope,enabled]);
 return enabled&&state?.scope===scope?state.items:[];
}
