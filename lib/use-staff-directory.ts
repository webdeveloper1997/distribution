'use client';
import {useEffect,useState} from 'react';
import {collection,onSnapshot} from './firestore';
import {db} from './firebase';
import {readArchiveCache,saveArchiveCache} from './ledger-cache';
import type {StaffMember} from './staff-directory';
export function useStaffDirectory(scope:string){
 const [staff,setStaff]=useState<StaffMember[]>([]);
 useEffect(()=>{let active=true,unsubscribe=()=>{};
  void (async()=>{let current=await readArchiveCache<StaffMember[]>(scope,'staff-directory-v1').catch(()=>undefined)??[];if(!active)return;setStaff(current);
   unsubscribe=onSnapshot(collection(db,'staffDirectory'),snapshot=>{if(!active)return;const incoming=snapshot.docs.map(doc=>({uid:doc.id,...doc.data()}) as StaffMember);if(snapshot.metadata.fromCache){const byId=new Map(current.map(member=>[member.uid,member]));for(const member of incoming)byId.set(member.uid,member);for(const change of (snapshot.docChanges?.()??[]))if(change.type==='removed')byId.delete(change.doc.id);current=[...byId.values()];}else current=incoming;setStaff(current);void saveArchiveCache(scope,'staff-directory-v1',current).catch(()=>{});},()=>{/* Cached names remain usable offline; the signed-in profile provides its own fallback. */});
  })();return()=>{active=false;unsubscribe();};
 },[scope]);
 return staff;
}
