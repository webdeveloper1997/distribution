'use client';
import {hasAdminPermissions} from '@/lib/account-access';

import {useEffect,useState} from 'react';
import {Trash2,X} from 'lucide-react';
import {db,requireUserId} from '@/lib/firebase';
import {setRetailerDeleted} from '@/lib/delete-retailer';
import {money,type Retailer} from '@/lib/ledger';
import {useAccount} from './auth-gate';
export default function DeleteRetailer({retailer,balance,ready,onClose,onSaved}:{retailer:Retailer;balance:number;ready:boolean;onClose:()=>void;onSaved:()=>void}){
 const {profile}=useAccount();const [busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{const handler=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();if(!busy)onClose();}};document.addEventListener('keydown',handler,true);return()=>document.removeEventListener('keydown',handler,true);},[busy,onClose]);
 async function remove(){if(busy)return;setError('');if(!navigator.onLine||!ready){setError('Connect and wait for all changes to sync before deleting.');return;}try{setBusy(true);await setRetailerDeleted(db,requireUserId(),retailer,true);onSaved();}catch(error){setError(error instanceof Error?error.message:'Could not delete retailer.');setBusy(false);}}
 if(!hasAdminPermissions(profile.role))return null;
 return <div className="form-backdrop"><section className="form-sheet" role="dialog" aria-modal="true" aria-labelledby="delete-retailer-title"><div className="sheet-handle"/><div className="form-heading"><h2 id="delete-retailer-title">Delete retailer</h2><button className="icon-button" disabled={busy} aria-label="Close delete retailer" onClick={onClose}><X size={22}/></button></div><p className="form-subtitle">{retailer.name}</p><p>Outstanding balance: <strong>Rs {money(balance)}</strong></p><p className="delete-explanation">This retailer moves to Deleted retailers and is removed from active outstanding totals. Its balance and full ledger stay available there. You can restore it later.</p>{error&&<p className="alert" role="alert">{error}</p>}<div className="review-actions"><button className="secondary" disabled={busy} onClick={onClose}>Cancel</button><button autoFocus className="primary delete-button" disabled={busy||!ready} onClick={()=>void remove()}><Trash2 size={17}/>{busy?'Deleting…':'Delete retailer'}</button></div></section></div>;
}
