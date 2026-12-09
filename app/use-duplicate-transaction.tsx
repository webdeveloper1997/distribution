'use client';
import {useEffect,useRef,useState} from 'react';
import {duplicateTransaction,recentTransactions,rememberTransactions} from '@/lib/recent-transactions';
import {money,type Entry} from '@/lib/ledger';
export function useDuplicateTransaction(scope:string,entries:Entry[]){
 const [duplicate,setDuplicate]=useState<Entry|null>(null),resolve=useRef<((value:boolean)=>void)|null>(null),recorded=useRef<Entry[]>([]);
 useEffect(()=>()=>{resolve.current?.(false);},[]);
 function answer(value:boolean){const pending=resolve.current;resolve.current=null;setDuplicate(null);pending?.(value);}
 async function check(candidates:Entry[]){const cancelled=new Set(entries.filter(e=>e.status==='cancelled').map(e=>e.id)),recent=[...recentTransactions(scope).filter(row=>!cancelled.has(row.entry.id)),...entries.map(entry=>({entry,savedAt:Date.parse(entry.createdAt)}))],match=duplicateTransaction(candidates,recent);if(match){setDuplicate(match);if(!await new Promise<boolean>(done=>{resolve.current=done;}))return false;}rememberTransactions(scope,candidates);recorded.current=candidates;return true;}
 function rollback(){rememberTransactions(scope,recorded.current,true);recorded.current=[];}
 const dialog=duplicate?<div className="duplicate-backdrop"><section className="duplicate-dialog" role="alertdialog" aria-modal="true" aria-labelledby="duplicate-title"><h2 id="duplicate-title">Possible duplicate</h2><p>The same {duplicate.type==='recovery'?'recovery':'sale'} of Rs {money(duplicate.amount)} was recorded less than a minute ago.</p><button type="button" className="secondary full" onClick={()=>answer(false)}>Cancel</button><button type="button" className="primary full" onClick={()=>answer(true)}>Continue to duplicate transaction</button></section></div>:null;
 return {check,rollback,dialog};
}
