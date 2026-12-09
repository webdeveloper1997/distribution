'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import type {QueryDocumentSnapshot} from './firestore';
import type {DSR} from './dsr';
import {readReportPage} from './report-page';

type Page={reports:DSR[];cursor:QueryDocumentSnapshot|undefined;hasMore:boolean;cached:boolean;time:number};
const sessionPages=new Map<string,Page>();
export function useReportPages(date:string,scope:string){
 const pageKey=JSON.stringify([scope,date]);
 const [reports,setReports]=useState<DSR[]>([]),[loading,setLoading]=useState(true),[hasMore,setHasMore]=useState(false),[error,setError]=useState(''),[cached,setCached]=useState(false);
 const cursor=useRef<QueryDocumentSnapshot|undefined>(undefined),generation=useRef(0),busy=useRef(false);
 const load=useCallback(async(reset=false)=>{
  if(busy.current&&!reset)return;
  const token=reset?++generation.current:generation.current;
  if(reset){cursor.current=undefined;setReports([]);setHasMore(false);}busy.current=true;setLoading(true);setError('');
  try{
   const page=await readReportPage(date,reset?undefined:cursor.current);
   if(token!==generation.current)return;
   cursor.current=page.cursor;setHasMore(page.hasMore);setCached(page.cached);
   setReports(previous=>{const all=reset?page.reports:[...new Map([...previous,...page.reports].map(r=>[r.id,r])).values()];sessionPages.set(pageKey,{reports:all,cursor:cursor.current,hasMore:page.hasMore,cached:page.cached,time:Date.now()});return all;});
  }catch(e){if(token===generation.current)setError(e instanceof Error?e.message:'Could not load reports.');}
  finally{if(token===generation.current){busy.current=false;setLoading(false);}}
 },[date,pageKey]);
 useEffect(()=>{
  ++generation.current;busy.current=false;const saved=sessionPages.get(pageKey);
  if(saved&&Date.now()-saved.time<60_000){setReports(saved.reports);cursor.current=saved.cursor;setHasMore(saved.hasMore);setCached(saved.cached);setLoading(false);setError('');}
  else void load(true);
  return()=>{++generation.current;busy.current=false;};
 },[date,load,pageKey]);
 const remember=(report:DSR)=>{sessionPages.clear();setReports(previous=>previous.map(r=>r.id===report.id?report:r));};
 const remove=(id:string)=>{sessionPages.clear();setReports(previous=>previous.filter(r=>r.id!==id));};
 return {reports,loading,hasMore,error,cached,loadMore:()=>load(),refresh:()=>load(true),remember,remove};
}
