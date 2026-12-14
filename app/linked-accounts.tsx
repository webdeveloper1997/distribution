'use client';
import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {X} from 'lucide-react';
import {useTagDialog} from './tag-chooser';
import {collection,getDocsFromServer} from '@/lib/firestore';
import {db} from '@/lib/firebase';
import {money,parseAmount,type Retailer} from '@/lib/ledger';
import {partyKey,matchReason,partySearch,offsetLimit,offsetEffect,type Party,type PartyKind} from '@/lib/party-offset';
import {linkedKeys,linkParties,previewOffset,postOffset} from '@/lib/party-offset-writes';
import {useAccount} from './auth-gate';

const Directory=createContext({accounts:[] as Retailer[],initial:'',openNew:(_key:string)=>{}});
export function PartyDirectory({accounts,children}:{accounts:Retailer[];children:ReactNode}){
 const [initial,openNew]=useState('');
 return <Directory.Provider value={{accounts,initial,openNew}}>{children}</Directory.Provider>;
}
export function useNewPartyLink(kind:PartyKind){
 const {openNew}=useContext(Directory),[wanted,setWanted]=useState(false);
 return {option:<label className="party-new-option"><input type="checkbox" checked={wanted} onChange={e=>setWanted(e.target.checked)}/>Link another account after saving</label>,saved:(id:string)=>{if(wanted)openNew(partyKey({kind,id}));}};
}
const displayNet=(n:number)=>n===0?'Settled':(n>0?'They owe us Rs ':'We owe them Rs ')+money(Math.abs(n));
export function useRequestedPartyLink(party:Party|undefined,setOpen:(open:boolean)=>void){
 const {initial,openNew}=useContext(Directory),key=party&&partyKey(party);
 useEffect(()=>{if(key&&initial===key){setOpen(true);openNew('');}},[initial,key,openNew,setOpen]);
}
export function AccountPicker({party,onClose}:{party:Party;onClose:()=>void}){
 const {accounts}=useContext(Directory),{profile}=useAccount();
 const [vendors,setVendors]=useState<Party[]>([]),[links,setLinks]=useState<string[]>([]),[ready,setReady]=useState(false),[retry,setRetry]=useState(0),[search,setSearch]=useState(''),[selected,setSelected]=useState<Party|null>(null),[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const [preview,setPreview]=useState<Awaited<ReturnType<typeof previewOffset>>|null>(null),[input,setInput]=useState(''),[review,setReview]=useState(false),lock=useRef(false);
 const panel=useRef<HTMLElement>(null);
 const close=()=>{if(!lock.current)onClose();};
 useTagDialog(panel,close);
 const kind=party.kind,id=party.id;
 useEffect(()=>{let current=true;setReady(false);setError('');
  Promise.all([linkedKeys(db,party),kind==='vendor'?Promise.resolve([]):getDocsFromServer(collection(db,'vendors')).then(rows=>rows.docs.filter(d=>!d.data().deleted).map(d=>({...d.data(),id:d.id,name:d.data().name,kind:'vendor' as const})))])
   .then(([keys,v])=>{if(current){setLinks(keys);setVendors(v);setReady(true);}}).catch(()=>{if(current)setError('Connect to load linked accounts.');});
  return()=>{current=false;};
 },[kind,id,retry]);
 const all:Party[]=[...accounts.filter(r=>!r.deletedAt&&!r.mergedInto).map(r=>({...r,kind:r.accountType??'retailer' as const})),...vendors].filter(p=>p.kind!==kind);
 const candidates=all.filter(p=>!links.includes(partyKey(p))&&(search.trim()?partySearch(p,search):!!matchReason(party,p))).sort((a,b)=>a.name.localeCompare(b.name));
 async function act(f:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setError('');setMessage('');try{if(!navigator.onLine)throw Error('Connect to manage linked balances.');await f();}catch(e){setError((e as Error).message);}finally{lock.current=false;setBusy(false);}}
 async function openPreview(p:Party){await act(async()=>{const next=await previewOffset(db,party,p);setPreview(next);setSelected(null);setInput('');setReview(false);});}
 const max=preview?offsetLimit(preview.one.net,preview.two.net):0;
 let amount=0;try{amount=parseAmount(input);}catch{}
 const effect=preview&&amount>0&&amount<=max?offsetEffect(preview.one.net,preview.two.net,amount):null;
 return <div className="tag-dialog-backdrop account-tools-backdrop" onClick={e=>{e.stopPropagation();close();}}><section className="tag-dialog" ref={panel} role="dialog" aria-modal="true" aria-label="Linked accounts" onClick={e=>e.stopPropagation()}><div className="form-heading"><h2>Linked accounts</h2><button className="icon-button" aria-label="Close linked accounts" disabled={busy} onClick={close}><X size={20}/></button></div><div className="party-panel">{error&&<p role="alert" className="alert">{error} <button className="text-button" disabled={busy} onClick={()=>{setPreview(null);setRetry(n=>n+1);}}>Refresh</button></p>}{message&&<p role="status">{message}</p>}
 {!ready&&!error&&<p role="status">Loading accounts…</p>}
 {ready&&!preview&&<>{all.filter(p=>links.includes(partyKey(p))).map(p=><button type="button" className="party-row" key={partyKey(p)} disabled={busy} onClick={()=>void openPreview(p)}><span><strong>{p.name}</strong><small>{p.kind}</small></span><b>Offset balances</b></button>)}
 <label>Find another account<input value={search} placeholder="Business name or phone" onChange={e=>{setSearch(e.target.value);setSelected(null);}}/></label>
 {candidates.length>0?<div className="party-list">{candidates.map(p=><button type="button" key={partyKey(p)} className="party-row" disabled={busy} aria-pressed={selected&&partyKey(selected)===partyKey(p)||false} onClick={()=>setSelected(p)}><span><strong>{p.name}</strong><small>{[p.kind,p.area,p.phone].filter(Boolean).join(' · ')}</small></span><small>{matchReason(party,p)}</small></button>)}</div>:<small>{search?'No matching accounts.':'Search to find an account with a different name.'}</small>}
 {selected&&<><p>Link {party.name} ({party.kind}) to {selected.name} ({selected.kind}) as the same business?</p><button type="button" className="primary" disabled={busy} onClick={()=>void act(async()=>{await linkParties(db,profile,party,selected);setLinks([...links,partyKey(selected)]);setSelected(null);setSearch('');setMessage('Accounts linked.');})}>Confirm link</button></>}</>}
 {preview&&<><h4>{review?'Review offset':'Offset confirmed balances'}</h4>{[preview.first,preview.second].map((p,i)=><div key={partyKey(p)} className="party-balance"><strong>{p.name} · {p.kind}</strong><span>{displayNet(i?preview.two.net:preview.one.net)}</span>{review&&effect&&<b>After offset · {displayNet(i?effect.secondAfter:effect.firstAfter)}</b>}</div>)}
 {max===0?<p>These accounts have no opposite balances to offset.</p>:review?<p>Offset <strong>Rs {money(amount)}</strong> in both ledgers. No cash or bank payment.</p>:<label>Offset amount (Rs)<input inputMode="decimal" value={input} onChange={e=>setInput(e.target.value)}/><small>Available to offset · Rs {money(max)}</small></label>}
 <div className="party-actions"><button type="button" className="secondary" disabled={busy} onClick={()=>{if(review)setReview(false);else setPreview(null);}}>Back</button>{max>0&&<button type="button" className="primary" disabled={busy||!effect} onClick={()=>{if(!review){setReview(true);return;}void act(async()=>{await postOffset(db,profile,preview,amount);setPreview(null);setMessage('Rs '+money(amount)+' offset in both ledgers.');});}}>{busy?'Saving…':review?'Confirm offset':'Review offset'}</button>}</div></>}
 </div></section></div>;
}
