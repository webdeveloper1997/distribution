'use client';
import {useEffect,useMemo,useState} from 'react';
import {collection,doc,onSnapshot,query,where} from '@/lib/firestore';
import {db} from '@/lib/firebase';
import type {DailyReport} from '@/lib/settlement-report';
import type {DSRCashRequest} from '@/lib/dsr-cash-requests';
import {withConfirmedCash} from '@/lib/published-dsr';
import SettlementReportView from './settlement-report';

export default function ApprovedDSR({date,onReview}:{date:string;onReview?:()=>void}){
 const [data,setData]=useState<{date:string;model:DailyReport|null}>(),[version,setVersion]=useState<{date:string;version:number|null}>(),[cash,setCash]=useState<{date:string;rows:DSRCashRequest[]}>(),[error,setError]=useState('');
 useEffect(()=>{
  setError('');
  const fail=()=>setError('Could not load the approved DSR. Reconnect and reopen this date.');
  const stops=[
   onSnapshot(doc(db,'publishedDSR',date),s=>{
    try{const model=s.exists()?JSON.parse(s.data().body) as DailyReport:null;if(model&&model.date!==date)throw Error();setData({date,model});}
    catch{setError('This report could not be opened. Ask an admin to republish it.');}
   },fail),
   onSnapshot(doc(db,'settlementReports',date),s=>setVersion({date,version:s.exists()?s.data().version:null}),fail),
   onSnapshot(query(collection(db,'dsrCashRequests'),where('date','==',date)),s=>setCash({date,rows:s.docs.map(d=>({...d.data(),id:d.id}) as DSRCashRequest)}),fail)
  ];
  return()=>stops.forEach(stop=>stop());
 },[date]);
 const model=useMemo(()=>data?.date===date&&version?.date===date&&cash?.date===date&&data.model?.version===version.version?withConfirmedCash(data.model!,cash.rows):null,[data,version,cash,date]);
 if(error)return <p className="alert" role="alert">{error}</p>;
 if(data?.date!==date||version?.date!==date||cash?.date!==date)return <p role="status">Loading approved DSR…</p>;
 if(!model)return <section className="settlement-section"><h3>{version.version?'Approved report is being prepared':'DSR awaiting admin approval'}</h3><p>{version.version?'An admin needs to open this date to publish its report. If entries changed after approval, they need review first.':'Select an approved date to view, download or share its report.'}</p>{onReview&&<button className="secondary" onClick={onReview}>Review DSR</button>}</section>;
 return <><SettlementReportView report={model} error="" onReview={onReview??(()=>{})}/>{onReview&&<button className="secondary full" onClick={onReview}>Review entries and changes</button>}</>;
}
