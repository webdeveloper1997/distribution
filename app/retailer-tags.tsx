'use client';
import {hasAdminPermissions} from '@/lib/account-access';

import {useRef,useState} from 'react';
import {collection,deleteDoc,doc,serverTimestamp,setDoc,updateDoc} from '@/lib/firestore';
import {Plus,Pencil,X} from 'lucide-react';
import {db,requireUserId} from '@/lib/firebase';
import {tagName,tagIds,visibleTags,MAX_RETAILER_TAGS,type RetailerTag} from '@/lib/retailer-tags';
import {creditGradeTagIds} from '@/lib/retailer-credit-grades';
import type {Retailer} from '@/lib/ledger';
import {useAccount} from './auth-gate';
import TagChooser,{useTagDialog} from './tag-chooser';
export function RetailerTagDialog({retailer,effectiveRetailer,tags,loaded,error,onRetry,onClose,onFailure}:{retailer:Retailer;effectiveRetailer:Retailer;tags:RetailerTag[];loaded:boolean;error:string;onRetry:()=>void;onClose:()=>void;onFailure:()=>void}){
 const {profile}=useAccount();const editable=hasAdminPermissions(profile.role)&&!retailer.deletedAt;
 const fixed=(retailer.tagIds??[]).filter(id=>creditGradeTagIds.has(id));
 function save(ids:string[]){if(!editable)throw Error('Admin access required.');const saving=updateDoc(doc(db,'retailers',retailer.id),{tagIds:tagIds([...fixed,...ids])});if(!navigator.onLine){saving.catch(onFailure);return;}return saving;}
 return <TagChooser title={editable?'Retailer tags':'Tags'} tags={editable?tags.filter(tag=>!creditGradeTagIds.has(tag.id)):visibleTags(effectiveRetailer,tags)} initialSelection={editable?(retailer.tagIds??[]).filter(id=>!creditGradeTagIds.has(id)):effectiveRetailer.tagIds??[]} readOnly={!editable} loaded={loaded} error={error} onRetry={onRetry} onClose={onClose} onApply={editable?save:undefined} maxSelected={MAX_RETAILER_TAGS-fixed.length}/>;
}
export default function TagManager({tags,loaded,loadError,onRetry,onClose}:{tags:RetailerTag[];loaded:boolean;loadError:string;onRetry:()=>void;onClose:()=>void}){
 const {profile}=useAccount();const [name,setName]=useState(''),[editing,setEditing]=useState(''),[error,setError]=useState(''),[limit,setLimit]=useState(25);
 const panel=useRef<HTMLElement>(null);useTagDialog(panel,onClose);
 const editableTags=tags.filter(tag=>!creditGradeTagIds.has(tag.id));
 if(!hasAdminPermissions(profile.role))return null;
 function submit(event:React.FormEvent){event.preventDefault();setError('');try{const value=tagName(name,tags,editing||undefined),uid=requireUserId();const saving=editing?updateDoc(doc(db,'retailerTags',editing),{name:value,updatedBy:uid,updatedAt:serverTimestamp()}):setDoc(doc(collection(db,'retailerTags')),{name:value,createdBy:uid,createdAt:serverTimestamp()});saving.catch(error=>setError('Could not save. Please retry.'));setName('');setEditing('');}catch(error){setError(error instanceof Error?error.message:'Could not save tag.');}}
 function remove(tag:RetailerTag){if(!window.confirm(`Delete the tag “${tag.name}” from all retailers?`))return;setError('');void deleteDoc(doc(db,'retailerTags',tag.id)).catch(error=>setError('Could not delete. Please retry.'));if(editing===tag.id){setEditing('');setName('');}}
 return <div className="tag-dialog-backdrop"><section ref={panel} className="tag-dialog" role="dialog" aria-modal="true" aria-labelledby="tags-title" data-tags-dialog><div className="sheet-handle"/><div className="form-heading"><h2 id="tags-title">Manage tags</h2><button className="icon-button" aria-label="Close tags" onClick={onClose}><X size={22}/></button></div>{loadError&&<p className="tag-dialog-notice" role="alert">Tags unavailable.<button className="text-button" onClick={onRetry}>Retry</button></p>}{error&&<p className="tag-dialog-notice" role="alert">{error}</p>}<form onSubmit={submit}><label>{editing?'Rename tag':'New tag name'}<input required maxLength={60} value={name} onChange={event=>setName(event.target.value)} placeholder="e.g. Wholesale or Follow up"/></label><div className="review-actions"><button className="primary" disabled={!loaded||!!loadError}><Plus size={16}/>{editing?'Save name':'Create tag'}</button>{editing&&<button type="button" className="secondary" onClick={()=>{setEditing('');setName('');}}>Cancel edit</button>}</div></form><div className="tag-manager-list">{editableTags.slice(0,limit).map(tag=><article key={tag.id}><strong>{tag.name}</strong><button className="tag-inline-action" aria-label={`Rename ${tag.name}`} disabled={!!loadError} onClick={()=>{setEditing(tag.id);setName(tag.name);}}><Pencil size={14}/></button><button className="tag-inline-action danger-text" aria-label={`Delete ${tag.name}`} disabled={!!loadError} onClick={()=>remove(tag)}><X size={15}/></button></article>)}{!editableTags.length&&<p className="quiet">No tags yet.</p>}{editableTags.length>limit&&<button className="secondary full" onClick={()=>setLimit(n=>n+25)}>Show more tags</button>}</div></section></div>;
}
