'use client';
import {useEffect,useRef,useState} from 'react';
import {collection,onSnapshot} from './firestore';
import {db} from './firebase';
import {readArchiveCache,saveArchiveCache} from './ledger-cache';
import type {RetailerTag} from './retailer-tags';
export function useRetailerTags(scope:string){
 const failed=useRef(false);
 const [tags,setTags]=useState<RetailerTag[]>([]),[error,setError]=useState(''),[loaded,setLoaded]=useState(false),[attempt,setAttempt]=useState(0);
 useEffect(()=>{let active=true,unsubscribe=()=>{};failed.current=false;const online=()=>{if(failed.current)setAttempt(value=>value+1);};window.addEventListener('online',online);setTags([]);setLoaded(false);setError('');
  void (async()=>{
   let current=await readArchiveCache<RetailerTag[]>(scope,'retailer-tags-v1').catch(()=>undefined)??[];
   if(!active)return;setTags(current);
   unsubscribe=onSnapshot(collection(db,'retailerTags'),{includeMetadataChanges:true},snapshot=>{
    if(!active)return;
    const incoming=snapshot.docs.map(doc=>({...doc.data(),id:doc.id}) as RetailerTag);
    if(snapshot.metadata.fromCache){const byId=new Map(current.map(tag=>[tag.id,tag]));for(const tag of incoming)byId.set(tag.id,tag);for(const change of (snapshot.docChanges?.()??[]))if(change.type==='removed')byId.delete(change.doc.id);current=[...byId.values()];}
    else current=incoming;
    setTags([...current].sort((a,b)=>a.name.localeCompare(b.name)));setLoaded(true);setError('');failed.current=false;
    void saveArchiveCache(scope,'retailer-tags-v1',current).catch(()=>{});
   },error=>{if(active){failed.current=true;setError('Tags unavailable.');setLoaded(true);}});
  })();return()=>{active=false;unsubscribe();window.removeEventListener('online',online);};
 },[scope,attempt]);
 return {tags,error,loaded,retry:()=>setAttempt(value=>value+1)};
}
