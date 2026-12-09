'use client';
import {Phone,Plus,X} from 'lucide-react';
import {MAX_CONTACTS,retailerContacts,type RetailerContact} from '@/lib/retailer-contacts';
import type {Retailer} from '@/lib/ledger';
export function ContactFields({value,onChange}:{value:RetailerContact[];onChange:(rows:RetailerContact[])=>void}){
 function edit(index:number,field:keyof RetailerContact,text:string){onChange(value.map((row,i)=>i===index?{...row,[field]:text}:row));}
 return <fieldset className="contact-fields"><legend>Phone contacts</legend>{value.map((row,index)=><div className="contact-editor" key={index}><label>Phone number {index+1}<input type="tel" autoComplete="tel" maxLength={40} value={row.phone} onChange={event=>edit(index,'phone',event.target.value)} placeholder="03xx xxxxxxx"/></label><label>Contact name (optional)<input dir="auto" autoComplete="off" maxLength={100} value={row.name} onChange={event=>edit(index,'name',event.target.value)} placeholder="e.g. Ahmed"/></label><button type="button" className="icon-button" aria-label={`Remove phone number ${index+1}`} onClick={()=>onChange(value.filter((_,i)=>i!==index))}><X size={18}/></button></div>)}<button className="secondary full" type="button" disabled={value.length>=MAX_CONTACTS} onClick={()=>onChange([...value,{phone:'',name:''}])}><Plus size={17}/> Add phone number</button></fieldset>;
}
export function ContactLinks({retailer}:{retailer:Retailer}){
 return <>{retailerContacts(retailer).map((contact,index)=><a key={index} href={`tel:${contact.phone}`} aria-label={`Call ${contact.name||retailer.name} at ${contact.phone}`}><Phone size={14}/><span>{contact.name&&<b dir="auto">{contact.name} · </b>}{contact.phone}</span></a>)}</>;
}
