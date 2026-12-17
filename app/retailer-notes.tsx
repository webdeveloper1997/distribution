'use client';
import {displayContact} from '@/lib/contact-review';
import {hasAdminPermissions} from '@/lib/account-access';

import {useRef} from 'react';
import {NotebookPen,Pencil,X} from 'lucide-react';
import {retailerNotes} from '@/lib/entry-edit';
import type {Entry,Retailer} from '@/lib/ledger';
import {useAccount} from './auth-gate';
import {useTagDialog} from './tag-chooser';
import EntryAttribution from './entry-attribution';
export function NotesButton({hasNotes,pending,onClick}:{hasNotes:boolean;pending:boolean;onClick:()=>void}){
 return <button className={`icon-button compact-notes-button${hasNotes?' has-notes':''}`} aria-label={pending?'View retailer notes, pending verification':'View retailer notes'} title={pending?'Retailer notes · Pending verification':'Retailer notes'} aria-haspopup="dialog" onClick={onClick}><NotebookPen size={18}/>{pending&&<span className="notes-pending-dot" aria-hidden="true"/>}</button>;
}
export default function RetailerNotesDialog({retailer,accounts,entries,pending,onClose,onEdit}:{retailer:Retailer;accounts:Retailer[];entries:Entry[];pending:Entry[];onClose:()=>void;onEdit:()=>void}){
 const {profile}=useAccount(),panel=useRef<HTMLElement>(null);
 useTagDialog(panel,onClose);
 const latest=pending.filter(entry=>entry.retailerId===retailer.id).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||b.id.localeCompare(a.id))[0];
 const shown=displayContact(retailer),waiting=shown.notes!==retailer.notes||retailer.contactReview?.kind==='new',notes=latest?latest.note:retailerNotes(shown,entries),sources=accounts.filter(account=>account.id!==retailer.id&&retailerNotes(account,entries));
 const ownPending=pending.some(entry=>entry.retailerId===retailer.id);
 return <div className="tag-dialog-backdrop notes-dialog-backdrop" onClick={onClose}><section className="tag-dialog notes-dialog" role="dialog" aria-modal="true" aria-label="Retailer notes" ref={panel} onClick={event=>event.stopPropagation()}><div className="form-heading"><h2>Retailer notes</h2><button className="icon-button" aria-label="Close notes" onClick={onClose}><X size={21}/></button></div><p className="form-subtitle">{retailer.name}</p>{waiting&&<small className="contact-waiting">Pending contact approval</small>}{notes?<p className={latest||waiting?'retailer-note-text pending-balance':'retailer-note-text verified-balance'} dir="auto">{notes}</p>:<p className="quiet">No notes.</p>}{sources.map(source=><section className="notes-source" key={source.id}><h3>{source.name}</h3><p className="retailer-note-text" dir="auto">{retailerNotes(source,entries)}</p></section>)}{pending.map(entry=><section className="pending-note" key={entry.id}><strong>Note change · Pending verification</strong>{entry.retailerId!==retailer.id&&<p>{accounts.find(account=>account.id===entry.retailerId)?.name}</p>}<small><EntryAttribution entry={entry}/></small><p className="retailer-note-text" dir="auto">{entry.note||'Clear notes'}</p><small>Shown provisionally until admin verification.</small></section>)}{!retailer.deletedAt&&<button className="secondary full" disabled={!hasAdminPermissions(profile.role)&&ownPending} onClick={onEdit}><Pencil size={15}/>{notes?'Edit notes':'Add notes'}</button>}</section></div>;
}
