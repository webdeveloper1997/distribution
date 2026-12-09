'use client';
import {useEffect,useState} from 'react';
import {doc,onSnapshot} from './firestore';
import {db} from './firebase';
import {readArchiveCache,saveArchiveCache} from './ledger-cache';
export type PaymentNumbers=Record<string,string>;
export function usePaymentDetails(scope:string){
 const [numbers,setNumbers]=useState<PaymentNumbers>({});
 useEffect(()=>{let active=true,unsubscribe=()=>{};setNumbers({});
  void (async()=>{const cached=await readArchiveCache<PaymentNumbers>(scope,'payment-details-v1').catch(()=>undefined);if(!active)return;if(cached)setNumbers(cached);
   unsubscribe=onSnapshot(doc(db,'settings','paymentDetails'),snapshot=>{if(!active||(!snapshot.exists()&&snapshot.metadata.fromCache))return;const raw=snapshot.data()?.numbers??{};const next=Object.fromEntries(Object.entries(raw).filter((row):row is [string,string]=>typeof row[1]==='string'));setNumbers(next);if(!snapshot.metadata.fromCache)void saveArchiveCache(scope,'payment-details-v1',next).catch(()=>{});},()=>{/* Retain cached payment details when disconnected. */});
  })();return()=>{active=false;unsubscribe();};
 },[scope]);
 return numbers;
}
