'use client';
import {useEffect,useRef,useState,type MutableRefObject} from 'react';
import {clearPurchaseDraft,savePurchaseDraft,type PurchaseDraft,type PriceDraft} from './purchase-draft';
export function usePurchaseDraft(key:string|undefined,value:PurchaseDraft|PriceDraft,finished?:MutableRefObject<boolean>){
 const latest=useRef(value);latest.current=value;const [warning,setWarning]=useState(false);
 useEffect(()=>{
  if(!key)return;
  function flush(){if(finished?.current)return;if('open' in latest.current&&!latest.current.open){clearPurchaseDraft(key!);return;}setWarning(!savePurchaseDraft(key!,latest.current));}
  flush();document.addEventListener('visibilitychange',flush);window.addEventListener('pagehide',flush);
  return()=>{document.removeEventListener('visibilitychange',flush);window.removeEventListener('pagehide',flush);};
 },[key,JSON.stringify(value),finished]);
 return warning;
}
