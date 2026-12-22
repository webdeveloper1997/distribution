'use client';
import {useEffect,useState} from 'react';
import {collection,doc,onSnapshot,query,where} from './firestore';
import {db} from './firebase';
import {hasAdminPermissions} from './account-access';
import {readArchiveCache,saveArchiveCache} from './ledger-cache';
import type {StaffTransfer} from './staff-transfers';
import {dsrExpenses,type Expense,type ExpenseCategory,type Handover,type StaffCash} from './expenses';
const sourceLabels:Record<string,string>={
 categories:'expense categories',expenses:'expenses',staffCash:'staff cash balances',
 handovers:'cash received',transfers:'staff cash handovers'
};
export function useExpenses(scope:string,uid:string,role:string,date:string,dsrOnly=false){
 const manage=hasAdminPermissions(role),[categories,setCategories]=useState<ExpenseCategory[]>([]),[expenses,setExpenses]=useState<Expense[]>([]),[staffCash,setStaffCash]=useState<StaffCash[]>([]),[handovers,setHandovers]=useState<Handover[]>([]),[transfers,setTransfers]=useState<StaffTransfer[]>([]),[error,setError]=useState(''),[ready,setReady]=useState(false),[loaded,setLoaded]=useState(false),[attempt,setAttempt]=useState(0);
 useEffect(()=>{let active=true;setCategories([]);setExpenses([]);setStaffCash([]);setHandovers([]);setTransfers([]);setReady(false);setLoaded(false);setError('');const seen=new Set<string>(),failed=new Map<string,string>(),expected=dsrOnly&&manage?5:4,key='expenses-v3:'+(dsrOnly?'dsr':'all')+':'+date+':'+(manage?'manage':uid),state:{categories:ExpenseCategory[];expenses:Expense[];staffCash:StaffCash[];handovers:Handover[];transfers:StaffTransfer[]}={categories:[],expenses:[],staffCash:[],handovers:[],transfers:[]};
  const update=()=>{if(!active)return;setCategories([...state.categories]);setExpenses(dsrOnly?dsrExpenses(state.expenses):[...state.expenses]);setStaffCash([...state.staffCash]);setHandovers([...state.handovers]);setTransfers([...state.transfers]);setReady(seen.size===expected);if(seen.size===expected)setLoaded(true);};void readArchiveCache<typeof state>(scope,key).then(saved=>{if(active&&saved&&seen.size===0){Object.assign(state,saved);setLoaded(true);update();}}).catch(()=>{});
  const refs=[['categories',manage?collection(db,'expenseCategories'):query(collection(db,'expenseCategories'),where('staffAllowed','==',true))],['expenses',manage?query(collection(db,'expenses'),where('date','==',date),...(dsrOnly?[where('origin','==','dsr')]:[])):query(collection(db,'expenses'),where('date','==',date),...(dsrOnly?[where('origin','==','dsr')]:[]),where('staffId','==',uid),where('staffVisible','==',true))],['staffCash',manage?collection(db,'staffCashAccounts'):doc(db,'staffCashAccounts',uid)],['handovers',manage?query(collection(db,'cashHandovers'),where('date','==',date)):query(collection(db,'cashHandovers'),where('date','==',date),where('staffId','==',uid))],...(dsrOnly&&manage?[['transfers',dsrTransferQuery(db,date)] as const]:[])] as const;
  const stops=refs.map(([name,ref])=>onSnapshot(ref as any,{includeMetadataChanges:true},(snapshot:any)=>{if(!active)return;if(snapshot.metadata.fromCache){if(name==='expenses'&&snapshot.metadata.hasPendingWrites){const pending=snapshot.docs.filter((d:any)=>d.metadata.hasPendingWrites).map((d:any)=>({...d.data(),id:d.id}));state.expenses=[...new Map([...state.expenses,...pending].map((e:Expense)=>[e.id,e])).values()];}seen.delete(name);update();return;}const rows=snapshot.docs?snapshot.docs.map((d:any)=>({...d.data(),id:d.id})):snapshot.exists()?[{...snapshot.data(),id:snapshot.id}]:[];(state[name] as any)=rows;if(snapshot.metadata.hasPendingWrites)seen.delete(name);else seen.add(name);update();if(seen.size===expected){setError('');void saveArchiveCache(scope,key,state).catch(()=>{});}},reason=>{if(active){
   seen.delete(name);failed.set(name,reason.code);
   update();
   const sources=[...failed.keys()].map(key=>sourceLabels[key]).join(', ');
   const cause=reason.code==='permission-denied'?' Check that your account still has access.':reason.code==='failed-precondition'?' The database query needs attention.':'';
   setError('Could not sync '+sources+'.'+cause);
  }}));return()=>{active=false;stops.forEach(stop=>stop());};
 },[scope,uid,manage,date,dsrOnly,attempt]);
 useEffect(()=>{
  if(!error)return;
  const reconnect=()=>setAttempt(n=>n+1);
  window.addEventListener('online',reconnect);
  return()=>window.removeEventListener('online',reconnect);
 },[error]);
 return {categories,expenses,staffCash,handovers,transfers,error,ready,loaded,retry:()=>setAttempt(n=>n+1)};
}
import {dsrTransferQuery} from './dsr-transfer-query';
