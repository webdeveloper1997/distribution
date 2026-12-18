'use client';
import {useEffect,useState} from 'react';
import {doc,onSnapshot} from '@/lib/firestore';
import {db} from '@/lib/firebase';
import {checkPlan,type BusinessTag,type Saved} from '@/lib/management';
import {savePlan} from '@/lib/business-reader';
import {useAccount} from './auth-gate';

export default function PartyBusinessTag({kind,id}:{kind:'customer'|'vendor';id:string}){
 const {profile,scope}=useAccount();
 const key='op-party-'+(kind==='customer'?'c':'v')+id;
 const [record,setRecord]=useState<Saved|null|undefined>();
 const [draft,setDraft]=useState<BusinessTag|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(false);
 useEffect(()=>onSnapshot(doc(db,'analyticsPlans',key),snapshot=>{
  try{
   const data=snapshot.data();
   setRecord(data?{id:key,version:data.version,plan:checkPlan(key,JSON.parse(data.body))}:null);
  }catch{setError('Could not read the business tag.');}
 },()=>setError('Could not load the business tag.')),[key,scope]);
 const current=record?.plan.type==='party'?record.plan.line:'Oil';
 const tag=draft??current;
 async function save(){
  if(busy||record===undefined)return;
  setBusy(true);setError('');setNotice(false);
  try{
   await savePlan(profile.uid,key,{type:'party',line:tag},record?.version??0);
   setDraft(null);setNotice(true);
  }catch(e){setError(e instanceof Error?e.message:'Could not save the business tag.');}
  finally{setBusy(false);}
 }
 return <div className="party-business-tag">
  <label>Business<select aria-label="Business" value={tag} disabled={busy||record===undefined||profile.role!=='admin'} onChange={e=>{setDraft(e.target.value as BusinessTag);setNotice(false);}}>
   {['Oil','Supply','Both'].map(line=><option key={line} value={line}>{line}</option>)}
  </select></label>
  {profile.role==='admin'&&draft!==null&&draft!==current&&<button className="secondary" type="button" disabled={busy} onClick={save}>{busy?'Saving…':'Save tag'}</button>}
  {notice&&<small role="status">Business tag saved</small>}
  {tag==='Both'&&<small>Sales and purchases default to Oil for this account.</small>}
  {error&&<small role="alert">{error}</small>}
 </div>;
}
