'use client';
import {lockBodyScroll} from '@/lib/body-scroll-lock';
import {hasAdminPermissions} from '@/lib/account-access';

import {useEffect,useRef,useState} from 'react';
import {ArrowLeftRight,Wallet,Clock,MapPin,Package,NotebookPen,Receipt,Store,TrendingUp,Truck,Tags,FlaskConical,Printer,Settings,X} from 'lucide-react';
import type {AdminSection} from './app-navigation';
import {collection,limit,onSnapshot,query,where} from '@/lib/firestore';
import {db} from '@/lib/firebase';
import {usePreview} from './transaction-approvals';
import {useAccount} from './auth-gate';
export const SETTINGS_SECTIONS=['retailer-credit','account-activity','print-activity','printer-settings','route-management'] as const;
export const isSettingsSection=(id?:string|null)=>SETTINGS_SECTIONS.some(section=>section===id);
export const ADMIN_SECTIONS=[
 {id:'contact-approvals',label:'Contact approvals',icon:Store},
 {id:'approvals',label:'Transaction approvals',icon:Receipt},
 {id:'my-wallet',label:'My wallet',icon:Wallet},
 {id:'staff-transfers',label:'Cash handovers',icon:ArrowLeftRight},
 {id:'assets',label:'Assets',icon:NotebookPen},
 {id:'customers',label:'Customers',icon:Store},
 {id:'cash-accounts',label:'Cash and accounts',icon:Wallet},
 {id:'family-friends',label:'Family and Friends',icon:Wallet},
 {id:'account-activity',label:'Account activity',icon:Clock},
 {id:'print-activity',label:'Print Activity',icon:Printer},
 {id:'route-management',label:'Route Management',icon:MapPin},
 {id:'expenses',label:'Expenses',icon:Receipt},
 {id:'supply-business',label:'Supply Business',icon:Package},
 {id:'profit-loss',label:'Profit & Loss',icon:TrendingUp},
 {id:'vendors',label:'Vendors',icon:Truck},
 {id:'inventory',label:'Inventory',icon:Package},
 {id:'printer-settings',label:'Printer Settings',icon:Printer},
 {id:'retailer-credit',label:'Retailer Credit Review',icon:TrendingUp},
 {id:'settings',label:'Settings',icon:Settings},
] as const;
export function availableSections(role:string){return ADMIN_SECTIONS.filter(section=>section.id==='my-wallet'?role!=='admin':(section.id==='contact-approvals'||section.id==='approvals'||section.id==='family-friends'||section.id==='assets'||section.id==='retailer-credit')?role==='admin':(hasAdminPermissions(role)&&section.id!=='account-activity')||(role==='admin'&&section.id==='account-activity')||section.id==='staff-transfers'||section.id==='inventory'||section.id==='expenses'||section.id==='printer-settings'||section.id==='settings');}
export default function AdminMenu({current,retailersSelected,activitySelected,onClose,onSelect,onRetailers,onActivity,onManageTags}:{current?:AdminSection;retailersSelected:boolean;activitySelected:boolean;onClose:()=>void;onSelect:(section:AdminSection)=>void;onRetailers:()=>void;onActivity:()=>void;onManageTags:()=>void}){
 const {waiting}=usePreview();
 const {profile,signOut,testing}=useAccount();const panel=useRef<HTMLElement>(null);
 const [dsrCashWaiting,setDSRCashWaiting]=useState(false);
 useEffect(()=>{
  if(!hasAdminPermissions(profile.role))return;
  return onSnapshot(query(collection(db,'dsrCashRequests'),where('status','in',['pending','not-received']),limit(1)),s=>setDSRCashWaiting(!s.empty),()=>setDSRCashWaiting(false));
 },[profile.uid,profile.role]);
 useEffect(()=>{
  const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;const unlockScroll=lockBodyScroll();
  panel.current?.querySelector<HTMLButtonElement>('button')?.focus();
  const key=(event:KeyboardEvent)=>{
   if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();onClose();}
   if(event.key!=='Tab')return;
   event.stopPropagation();const items=panel.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)');if(!items?.length)return;
   const first=items[0],last=items[items.length-1];
   if(!panel.current?.contains(document.activeElement)){event.preventDefault();first.focus();}
   else if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
   else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  };
  document.addEventListener('keydown',key,true);return()=>{document.removeEventListener('keydown',key,true);unlockScroll();if(previous?.isConnected)previous.focus();};
 },[profile.role,onClose]);
 return <div className="admin-menu-backdrop" onClick={onClose}><aside id="admin-navigation-drawer" className="admin-menu" role="dialog" aria-modal="true" aria-labelledby="admin-menu-title" ref={panel} onClick={event=>event.stopPropagation()}><header><h2 id="admin-menu-title">Menu</h2><button className="icon-button" aria-label="Close menu" onClick={onClose}><X size={22}/></button></header><nav aria-label="Main menu"><button className={retailersSelected?'current':''} aria-current={retailersSelected?'page':undefined} onClick={onRetailers}><Store size={20}/>Retailers</button><button className={activitySelected?'current':''} aria-current={activitySelected?'page':undefined} onClick={onActivity}><NotebookPen size={20}/>Activity</button>{profile.role==='admin'&&<button onClick={onManageTags}><Tags size={20}/>Manage tags</button>}<hr/>{availableSections(profile.role).filter(section=>section.id!=='inventory'&&!isSettingsSection(section.id)).map(section=><button key={section.id} className={(current===section.id||section.id==='settings'&&isSettingsSection(current))?'current':''} aria-current={current===section.id||section.id==='settings'&&isSettingsSection(current)?'page':undefined} onClick={()=>onSelect(section.id)}><section.icon size={20}/>{section.label}{section.id==='approvals'&&waiting>0&&<small className="pending-balance">{waiting} pending</small>}{section.id==='staff-transfers'&&dsrCashWaiting&&<small className="pending-notice">Receipt needed</small>}</button>)}{profile.role==='admin'&&!testing&&<><hr/><button onClick={()=>window.location.assign('/?workspace=test')}><FlaskConical size={20}/>Test workspace</button></>}<hr/><button onClick={()=>void signOut()}>Sign out</button></nav></aside></div>;
}
