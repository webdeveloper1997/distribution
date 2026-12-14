'use client';
import {useEffect,useState} from 'react';
import {Bell,ChevronRight,X} from 'lucide-react';
import {accountStorageKey} from '@/lib/account-access';
import {useDSRCloseNotices} from '@/lib/use-dsr-day-close';

export default function DSRCloseNotice({scope,onReview}:{scope:string;onReview:(date:string)=>void}){
 const notices=useDSRCloseNotices(scope,true),key=accountStorageKey(scope,'dsr-close-notices');
 const [seen,setSeen]=useState<string[]>([]);
 useEffect(()=>{
  try{const saved:unknown=JSON.parse(localStorage.getItem(key)??'[]');setSeen(Array.isArray(saved)?saved.filter(id=>typeof id==='string'):[]);}catch{setSeen([]);}
 },[key]);
 const notice=notices.find(item=>!seen.includes(item.date+':'+item.version));
 if(!notice)return null;
 function dismiss(){
  if(!notice)return;
  const next=[notice.date+':'+notice.version,...seen].slice(0,40);
  setSeen(next);
  try{localStorage.setItem(key,JSON.stringify(next));}catch{/* The notification can still be dismissed in this session. */}
 }
 return <div className="dsr-close-notice" role="status">
  <Bell size={19}/>
  <button type="button" onClick={()=>{dismiss();onReview(notice.date);}}><strong>{notice.staffName} closed the day</strong><small>{notice.date} · Review entries</small><ChevronRight size={17}/></button>
  <button type="button" className="icon-button" aria-label="Dismiss day close notification" onClick={dismiss}><X size={17}/></button>
 </div>;
}
