'use client';
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Tags,X} from 'lucide-react';
import {doc,onSnapshot} from '@/lib/firestore';
import {db} from '@/lib/firebase';
import {checkPlan,type BusinessTag,type Saved} from '@/lib/management';
import {savePlan} from '@/lib/business-reader';
import {useAccount} from './auth-gate';
import {AccountIcon} from './account-tools';
import {useTagDialog} from './tag-chooser';

export function usePartyBusinessTag(kind:'customer'|'vendor',id:string){
 const {scope}=useAccount();
 const key='op-party-'+(kind==='customer'?'c':'v')+id;
 const [record,setRecord]=useState<Saved|null|undefined>();
 const [error,setError]=useState('');
 useEffect(()=>onSnapshot(doc(db,'analyticsPlans',key),snapshot=>{
  try{
   const data=snapshot.data();
   setRecord(data?{id:key,version:data.version,plan:checkPlan(key,JSON.parse(data.body))}:null);
   setError('');
  }catch{setError('Could not read the business tag.');}
 },()=>setError('Could not load the business tag.')),[key,scope]);
 return {key,record,error,current:record?.plan.type==='party'?record.plan.line:'Oil' as const};
}
type State=ReturnType<typeof usePartyBusinessTag>;
export default function PartyBusinessTag({kind,id}:{kind:'customer'|'vendor';id:string}){
 return <BusinessTagButton state={usePartyBusinessTag(kind,id)}/>;
}
export function BusinessTagButton({state}:{state:State}){
 const [open,setOpen]=useState(false);
 return <><AccountIcon label={'Business tag · '+state.current} icon={Tags} onClick={()=>setOpen(true)}/>
 {open&&createPortal(<TagSheet state={state} close={()=>setOpen(false)}/>,document.body)}</>;
}
function TagSheet({state,close}:{state:State;close:()=>void}){
 const {profile}=useAccount(),panel=useRef<HTMLElement>(null),lock=useRef(false);
 const [draft,setDraft]=useState<BusinessTag|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const selected=draft??state.current,editable=profile.role==='admin';
 const dismiss=()=>{if(!lock.current)close();};
 useTagDialog(panel,dismiss);
 async function save(){
  if(lock.current||state.record===undefined||!editable)return;
  lock.current=true;setBusy(true);setError('');
  try{await savePlan(profile.uid,state.key,{type:'party',line:selected},state.record?.version??0);close();}
  catch(e){setError(e instanceof Error?e.message:'Could not save the business tag.');}
  finally{lock.current=false;setBusy(false);}
 }
 return <div className="tag-dialog-backdrop account-tools-backdrop" onClick={dismiss}>
  <section className="tag-dialog" role="dialog" aria-modal="true" aria-label="Business tag" ref={panel} onClick={e=>e.stopPropagation()}>
   <div className="form-heading"><h2>Business tag</h2><button type="button" className="icon-button" aria-label="Close business tag" disabled={busy} onClick={dismiss}><X size={20}/></button></div>
   {(error||state.error)&&<p role="alert" className="alert">{error||state.error}</p>}
   {state.record===undefined?!state.error&&<p role="status">Loading business tag…</p>:<>
    <div className="tag-palette">{(['Oil','Supply','Both'] as const).map(line=><button key={line} type="button" className={'tag-pill'+(selected===line?' selected':'')} aria-pressed={selected===line} disabled={!editable||busy} onClick={()=>setDraft(line)}>{line}</button>)}</div>
    {selected==='Both'&&<p className="input-hint">Unallocated transactions for this account report under Oil.</p>}
    {editable&&<div className="tag-picker-footer"><button type="button" className="primary" disabled={busy||selected===state.current} onClick={save}>{busy?'Saving…':'Save tag'}</button></div>}
   </>}
  </section>
 </div>;
}
