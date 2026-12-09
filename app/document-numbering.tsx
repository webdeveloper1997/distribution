'use client';
import {useEffect} from 'react';
import {db} from '@/lib/firebase';
import {refillDocumentNumbers} from '@/lib/numbering';
import {useAccount} from './auth-gate';
export default function DocumentNumbering(){
 const {profile,scope}=useAccount();
 useEffect(()=>{let active=true;const refill=()=>{if(active&&navigator.onLine&&document.visibilityState==='visible')void refillDocumentNumbers(db,profile.uid,scope).catch(()=>{/* The entry form explains allocation errors; existing offline batches stay usable. */});};refill();window.addEventListener('online',refill);document.addEventListener('visibilitychange',refill);return()=>{active=false;window.removeEventListener('online',refill);document.removeEventListener('visibilitychange',refill);};},[profile.uid,scope]);
 return null;
}
