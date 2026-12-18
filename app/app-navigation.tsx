'use client';
import {createContext,useCallback,useContext,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import type {Entry} from '@/lib/ledger';

export type AdminSection='my-wallet'|'contact-approvals'|'approvals'|'staff-transfers'|'assets'|'settings'|'retailer-credit'|'print-activity'|'printer-settings'|'family-friends'|'customers'|'cash-accounts'|'account-activity'|'route-management'|'expenses'|'supply-business'|'profit-loss'|'vendors'|'inventory';
export type AppScreen={
 printingStatement?:boolean; receiptEntryId?:string|null; adminMenuOpen?:boolean; adminSection?:AdminSection|null; cashTransferOpen?:boolean; cashDirect?:{account:import('@/lib/cash-accounts').CashAccountId;kind:'deposit'|'withdrawal'}|null; cashHistoryAccount?:import('@/lib/cash-accounts').CashAccountId|null;
 tab:'retailers'|'activity'|'dsr'|'verifications'|'analytics'; selected:string|null;
 action:'sale-return'|'visit'|'recovery'|'sale'|'cash-sale'|'sale-choice'|'adjustment'|'note'|'contact'|null;
 editing:Entry|null; addingRetailer:boolean; mergingRetailers?:boolean; managingTags?:boolean; taggingRetailer?:boolean; viewingNotes?:boolean; tagFilterOpen?:boolean; deletingRetailer?:boolean; filters:boolean;
 dsrDate?:string; dsrView:'list'|'draft'|'report'; dsrReportId:string|null; dsrRowOpen:boolean; dsrDeleteOpen?:boolean; dsrStep?:number; dsrRowStep?:number;
};
export const homeScreen:AppScreen={printingStatement:false,receiptEntryId:null,adminMenuOpen:false,adminSection:null,cashTransferOpen:false,cashDirect:null,cashHistoryAccount:null,managingTags:false,taggingRetailer:false,viewingNotes:false,tagFilterOpen:false,deletingRetailer:false,tab:'retailers',selected:null,action:null,editing:null,addingRetailer:false,mergingRetailers:false,filters:false,dsrDate:undefined,dsrView:'list',dsrReportId:null,dsrRowOpen:false,dsrDeleteOpen:false,dsrStep:0,dsrRowStep:0};
type HistoryEntry={kind:'screen';screen:AppScreen;depth:number}|{kind:'boundary'};
type Navigation={screen:AppScreen;navigate:(changes:Partial<AppScreen>,replace?:boolean)=>void;back:()=>void;dismiss:()=>void;goBack:(steps:number)=>void};
const Context=createContext<Navigation|null>(null);
const stateKey='recoveryNavigation';
const exitWindow=2500;
function normalizeScreen(screen:AppScreen):AppScreen{
 return {...homeScreen,...screen,deletingRetailer:!!screen.selected&&screen.deletingRetailer===true};
}

export function AppNavigation({children}:{children:ReactNode}){
 const [screen,setScreen]=useState<AppScreen>(homeScreen),[exitHint,setExitHint]=useState(false);
 const current=useRef({screen:homeScreen,depth:0}),armedUntil=useRef(0),skipWizardBack=useRef(false),hintTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const clearHint=useCallback(()=>{armedUntil.current=0;setExitHint(false);if(hintTimer.current)clearTimeout(hintTimer.current);},[]);
 const write=useCallback((entry:HistoryEntry,replace=false)=>{
  // Preserve the framework's own history fields; only attach our navigation state.
  const data={...window.history.state,[stateKey]:entry};
  if(replace)window.history.replaceState(data,'');else window.history.pushState(data,'');
 },[]);
 useLayoutEffect(()=>{
  const stored=window.history.state?.[stateKey] as HistoryEntry|undefined;
  if(stored?.kind==='screen'&&(stored.screen.action as string)==='promise')stored.screen={...stored.screen,action:null};
  if(stored?.kind==='screen'&&stored.screen.tab==='verifications')stored.screen={...homeScreen,tab:'dsr'};
  if(stored?.kind==='screen'){
   const restored=normalizeScreen({...stored.screen,deletingRetailer:false});
   current.current={screen:restored,depth:stored.depth};setScreen(restored);
  }else{
   write({kind:'boundary'},true);write({kind:'screen',screen:homeScreen,depth:0});
  }
  function onPop(event:PopStateEvent){
   const entry=event.state?.[stateKey] as HistoryEntry|undefined;
   if(entry?.kind==='screen'&&(entry.screen.action as string)==='promise')entry.screen={...entry.screen,action:null};
   if(entry?.kind==='screen'&&entry.screen.tab==='verifications')entry.screen={...homeScreen,tab:'dsr'};
   if(entry?.kind==='screen'){
    entry.screen=normalizeScreen(entry.screen);
    clearHint();
    const active=current.current;
    const skipping=skipWizardBack.current;skipWizardBack.current=false;
    // Wizard fields replace the current entry. Back reconstructs the previous
    // field, keeping the history compact when a completed report is submitted.
    if(!skipping&&entry.depth<active.depth&&active.screen.dsrView==='draft'){
     const row=active.screen.dsrRowOpen;
     const step=row?(active.screen.dsrRowStep??0):(active.screen.dsrStep??0);
     if(step>0){
      const previous={...active.screen,...(row?{dsrRowStep:step-1}:{dsrStep:step-1})};
      write({kind:'screen',screen:previous,depth:active.depth});
      current.current={screen:previous,depth:active.depth};setScreen(previous);return;
     }
    }
    current.current={screen:entry.screen,depth:entry.depth};setScreen(entry.screen);return;
   }
   if(entry?.kind!=='boundary')return;
   if(armedUntil.current>Date.now()){
    clearHint();
    // Release control to the browser / installed-app shell. Never force-close a tab.
    window.history.back();return;
   }
   current.current={screen:homeScreen,depth:0};setScreen(homeScreen);
   write({kind:'screen',screen:homeScreen,depth:0});
   armedUntil.current=Date.now()+exitWindow;setExitHint(true);
   hintTimer.current=setTimeout(()=>{armedUntil.current=0;setExitHint(false);},exitWindow);
  }
  // A page restored from the back-forward cache needs its root guard again.
  function onPageShow(event:PageTransitionEvent){if(event.persisted&&window.history.state?.[stateKey]?.kind==='boundary'){clearHint();current.current={screen:homeScreen,depth:0};setScreen(homeScreen);write({kind:'screen',screen:homeScreen,depth:0});}}
  window.addEventListener('popstate',onPop);window.addEventListener('pageshow',onPageShow);
  return()=>{window.removeEventListener('popstate',onPop);window.removeEventListener('pageshow',onPageShow);if(hintTimer.current)clearTimeout(hintTimer.current);};
 },[clearHint,write]);
 const navigate=useCallback((changes:Partial<AppScreen>,replace=false)=>{
  clearHint();const previous=current.current.screen;
  const next=normalizeScreen({...previous,...changes,...(changes.selected!==undefined&&changes.selected!==previous.selected?{deletingRetailer:false}:{})});
  if(JSON.stringify(next)===JSON.stringify(current.current.screen))return;
  const depth=current.current.depth+(replace?0:1);
  write({kind:'screen',screen:next,depth},replace);current.current={screen:next,depth};setScreen(next);
 },[clearHint,write]);
 const back=useCallback(()=>window.history.back(),[]);
 const goBack=useCallback((steps:number)=>window.history.go(-Math.max(1,Math.floor(steps))),[]);
 const dismiss=useCallback(()=>{skipWizardBack.current=true;window.history.back();},[]);
 return <Context.Provider value={{screen,navigate,back,dismiss,goBack}}>{children}{exitHint&&<div className="toast" role="status">Press Back again to leave</div>}</Context.Provider>;
}
export function useAppNavigation(){const navigation=useContext(Context);if(!navigation)throw Error('App navigation is unavailable.');return navigation;}
