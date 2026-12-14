'use client';
import {useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Ellipsis,Link2,X,type LucideIcon} from 'lucide-react';
import type {Party} from '@/lib/party-offset';
import {AccountPicker,useRequestedPartyLink} from './linked-accounts';
import {useTagDialog} from './tag-chooser';

type Tool={label:string;icon:LucideIcon;run:()=>void;shortcut?:boolean;danger?:boolean;disabled?:boolean;hint?:string};
export function AccountIcon({label,icon:Icon,onClick}:{label:string;icon:LucideIcon;onClick:()=>void}){
 return <button type="button" className="icon-button account-tool-icon" aria-label={label} title={label} aria-haspopup="dialog" onClick={onClick}><Icon size={19} aria-hidden="true"/></button>;
}
export function AccountTools({party,actions}:{party?:Party;actions:(Tool|false|undefined)[]}){
 const [open,setOpen]=useState(false),[linked,setLinked]=useState(false);
 useRequestedPartyLink(party,setLinked);
 const available=actions.filter((a):a is Tool=>!!a);
 if(party)available.push({label:'Linked accounts',icon:Link2,run:()=>setLinked(true)});
 if(!available.length)return null;
 const shortcuts=available.filter(a=>a.shortcut);
 return <>{shortcuts.map(a=><span className="account-shortcut" key={a.label}><AccountIcon label={a.label} icon={a.icon} onClick={a.run}/></span>)}<AccountIcon label="More account actions" icon={Ellipsis} onClick={()=>setOpen(true)}/>
 {open&&createPortal(<ToolSheet actions={[...available.filter(a=>!a.danger),...available.filter(a=>a.danger)]} onClose={()=>setOpen(false)}/>,document.body)}
 {linked&&party&&createPortal(<AccountPicker party={party} onClose={()=>setLinked(false)}/>,document.body)}</>;
}
function ToolSheet({actions,onClose}:{actions:Tool[];onClose:()=>void}){
 const panel=useRef<HTMLElement>(null);
 useTagDialog(panel,onClose);
 return <div className="tag-dialog-backdrop account-tools-backdrop" onClick={e=>{e.stopPropagation();onClose();}}><section className="tag-dialog account-tools-sheet" role="dialog" aria-modal="true" aria-label="Account actions" ref={panel} onClick={e=>e.stopPropagation()}>
 <div className="form-heading"><h2>Account actions</h2><button className="icon-button" aria-label="Close account actions" onClick={onClose}><X size={20}/></button></div>
 <div className="account-tool-list">{actions.map(({label,icon:Icon,run,danger,disabled,hint})=><button key={label} type="button" disabled={disabled} className={danger?'destructive':''} onClick={()=>{onClose();run();}}><Icon size={20}/><span>{label}{hint&&<small>{hint}</small>}</span></button>)}</div>
 </section></div>;
}
