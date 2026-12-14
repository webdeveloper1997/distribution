'use client';
import {useEffect,useRef,useState} from 'react';
import {RefreshCw} from 'lucide-react';
import {money,type Retailer} from '@/lib/ledger';
import {creditGrades,creditGradeLabels,publishedRetailerGrade,type CreditGradePublication} from '@/lib/retailer-credit-grades';
import {readCreditReviewRun,refreshRetailerCredit,type CreditReviewRun} from '@/lib/retailer-credit-store';
import {useAccount} from './auth-gate';

type Props={retailers:Retailer[];publication?:CreditGradePublication;loaded:boolean;error:string};

export function CreditAnalytics({retailers,publication,loaded,error}:Props){
 if(error)return <p role="alert" className="alert">{error}</p>;
 if(!loaded)return <p className="quiet">Loading retailer grades…</p>;
 const counts={good:0,medium:0,bad:0};
 let ungraded=0;
 for(const retailer of retailers){
  const grade=publishedRetailerGrade(retailer,publication);
  if(grade)counts[grade]++;else ungraded++;
 }
 return <section aria-label="Retailer grade summary" className="credit-analytics">
  <div className="credit-grade-cards">{creditGrades.map(grade=><article key={grade} className={'credit-grade-card '+grade}><h2>{creditGradeLabels[grade]}</h2><strong>{counts[grade]}</strong><span>retailers</span></article>)}</div>
  <p className="input-hint">{publication?<>Updated for {publication.asOf}</>:'Existing retailer grades'}{ungraded>0&&<> · {ungraded} unrated</>}</p>
 </section>;
}

export function CreditReviewSettings(props:Props){
 const {profile}=useAccount();
 const busyRef=useRef(false);
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const [run,setRun]=useState<CreditReviewRun>();
 const [limit,setLimit]=useState(25);
 const runId=props.publication?.runId;
 useEffect(()=>{
  if(!runId||profile.role!=='admin')return;
  let active=true;
  void readCreditReviewRun(runId).then(value=>{if(active)setRun(value);},()=>{if(active)setNotice('Review details could not be loaded.');});
  return()=>{active=false;};
 },[runId,profile.role]);
 if(profile.role!=='admin')return null;
 async function refresh(){
  if(busyRef.current)return;
  busyRef.current=true;setBusy(true);setError('');setNotice('');
  try{const result=await refreshRetailerCredit(profile.uid);setRun(result);setNotice('Retailer grades updated.');}
  catch(e){setError(e instanceof Error?e.message:'The update could not finish. Please retry.');}
  finally{busyRef.current=false;setBusy(false);}
 }
 const order={bad:0,medium:1,good:2};
 const rows=props.retailers.flatMap(r=>{
  const review=run?.reviews[r.id];
  return review?[{name:r.name,id:r.id,...review}]:[];
 }).sort((a,b)=>order[a.grade]-order[b.grade]||b.overdue-a.overdue||a.name.localeCompare(b.name));
 return <section className="credit-review">
  <p className="form-subtitle">Each credit sale is due one calendar month after the sale date. Refresh grades any day using confirmed ledger entries.</p>
  <button type="button" className="primary" disabled={busy||!props.loaded||!!props.error} onClick={()=>void refresh()}><RefreshCw size={18}/>{busy?'Updating grades…':'Update Grades'}</button>
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert" className="alert">{error}</p>}
  <CreditAnalytics {...props}/>
  {rows.length>0&&<section aria-label="Retailer credit review details" className="credit-review-details"><h2>Retailer details</h2>
   {rows.slice(0,limit).map(row=><article key={row.id} className="credit-review-row"><div><strong>{row.name}</strong><p>{row.reason} · {row.evidence} evidence</p></div><div><strong>{creditGradeLabels[row.grade]} · {row.score}/100</strong><p>Rs {money(row.overdue)} overdue{row.estimatedOverdue>0&&<> · Rs {money(row.estimatedOverdue)} estimated</>}</p></div></article>)}
   {limit<rows.length&&<button type="button" className="secondary full" onClick={()=>setLimit(value=>value+25)}>Show more retailers</button>}
  </section>}
 </section>;
}
