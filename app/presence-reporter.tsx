'use client';
import {useEffect} from 'react';
import {accountStorageKey} from '@/lib/account-access';
import {PRESENCE_INTERVAL_MS,presenceReporter} from '@/lib/account-presence';
import {recordAccountContact} from '@/lib/account-presence-write';
import {db} from '@/lib/firebase';
import {useAccount} from './auth-gate';
export default function PresenceReporter(){
 const {scope,profile}=useAccount();
 useEffect(()=>{
  const key=accountStorageKey(scope,'last-online-success-v1');
  const reporter=presenceReporter({
   canReport:()=>navigator.onLine&&document.visibilityState==='visible',now:()=>Date.now(),
   readLastSuccess:()=>Number(localStorage.getItem(key))||0,saveLastSuccess:time=>localStorage.setItem(key,String(time)),
   report:active=>recordAccountContact(db,profile.uid,active),
   withLock:async work=>{if(navigator.locks)await navigator.locks.request(key,{ifAvailable:true},async lock=>{if(lock)await work();});else await work();},
  });
  const tick=()=>{void reporter.tick();};tick();
  const timer=setInterval(tick,Math.min(PRESENCE_INTERVAL_MS,60000));
  window.addEventListener('online',tick);document.addEventListener('visibilitychange',tick);
  return()=>{reporter.stop();clearInterval(timer);window.removeEventListener('online',tick);document.removeEventListener('visibilitychange',tick);};
 },[scope,profile.uid]);
 return null;
}
