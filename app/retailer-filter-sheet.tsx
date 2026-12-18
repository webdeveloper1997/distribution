'use client';
import {useMemo,useRef,useState,type ReactNode} from 'react';
import {CalendarClock,Check,MapPin,SlidersHorizontal,X} from 'lucide-react';
import {filterAreaNames,NO_AREA,NO_ROUTE,type RouteCatalog} from '@/lib/route-management';
import {MAX_INACTIVE_MONTHS,type CoordinatesFilter,type EntryTypeFilter,type VerificationFilter} from '@/lib/retailer-filters';
import type {RetailerTag} from '@/lib/retailer-tags';
import {useKeyboardViewport} from '@/lib/use-keyboard-viewport';
import {useTagDialog} from './tag-chooser';

export type RetailerFilterValues={months:string;route:string;area:string;coordinates:CoordinatesFilter;min:string;age:string;entryType:EntryTypeFilter;verification:VerificationFilter;sort:string;tags:string[];showDeleted:boolean};
export const defaultRetailerFilters:RetailerFilterValues={months:'',route:'',area:'',coordinates:'',min:'',age:'0',entryType:'',verification:'',sort:'balance',tags:[],showDeleted:false};

export default function RetailerFilterSheet({initial,catalog,usedAreas,tags,tagsLoaded,tagsError,onRetryTags,deletedSummary,entryOptions,onClose,onApply}:{
 initial:RetailerFilterValues;catalog:RouteCatalog;usedAreas:string[];tags:RetailerTag[];tagsLoaded:boolean;tagsError:string;onRetryTags:()=>void;deletedSummary:string;entryOptions:ReactNode;onClose:()=>void;onApply:(value:RetailerFilterValues)=>void;
}){
 const [draft,setDraft]=useState(initial),[tagSearch,setTagSearch]=useState('');
 const panel=useRef<HTMLElement>(null),viewport=useKeyboardViewport();
 useTagDialog(panel,onClose);
 const areas=useMemo(()=>filterAreaNames(catalog,draft.route,usedAreas),[catalog,draft.route,usedAreas]);
 const routes=useMemo(()=>[...catalog.routes].sort((a,b)=>a.name.localeCompare(b.name)),[catalog]);
 const visibleTags=tags.filter(tag=>tag.name.toLowerCase().includes(tagSearch.trim().toLowerCase()));
 const set=<K extends keyof RetailerFilterValues>(key:K,value:RetailerFilterValues[K])=>setDraft(current=>({...current,[key]:value}));
 return <div className="retailer-filter-backdrop" style={viewport?{height:viewport.height,top:viewport.top,bottom:'auto'}:undefined} onClick={event=>{if(event.target===event.currentTarget)onClose();}}>
  <section ref={panel} className="retailer-filter-sheet" role="dialog" aria-modal="true" aria-labelledby="retailer-filter-title">
   <header><span className="retailer-filter-icon"><SlidersHorizontal size={20}/></span><h2 id="retailer-filter-title">Retailer filters</h2><button type="button" className="icon-button" aria-label="Close filters" onClick={onClose}><X size={21}/></button></header>
   <form onSubmit={event=>{event.preventDefault();onApply(draft);}}>
    <div className="retailer-filter-body">
     <section className="retailer-filter-feature">
      <h3><CalendarClock size={18}/> Inactivity</h3>
      <label>Months without transactions<input type="number" inputMode="numeric" min="1" max={MAX_INACTIVE_MONTHS} step="1" placeholder="Any time" value={draft.months} onChange={event=>set('months',event.target.value)} aria-describedby="inactive-filter-hint"/></label>
      <p id="inactive-filter-hint">Show retailers with no transactions for at least this many months.</p>
      <div className="chips">{['2','3','6'].map(months=><button type="button" key={months} className={draft.months===months?'chip active':'chip'} aria-pressed={draft.months===months} onClick={()=>set('months',draft.months===months?'':months)}>{months} months</button>)}</div>
     </section>
     <h3><MapPin size={17}/> Location</h3>
     <div className="retailer-filter-grid">
      <label>Route<select aria-label="Filter retailers by route" value={draft.route} onChange={event=>setDraft(current=>({...current,route:event.target.value,area:''}))}><option value="">All routes</option><option value={NO_ROUTE}>No route assigned</option>{routes.map(route=><option key={route.id} value={route.id}>{route.name}</option>)}</select></label>
      <label>Area<select aria-label="Filter retailers by area" value={draft.area} onChange={event=>set('area',event.target.value)}><option value="">All areas</option>{(!draft.route||draft.route===NO_ROUTE)&&<option value={NO_AREA}>No area assigned</option>}{areas.map(area=><option key={area} value={area}>{area}</option>)}</select></label>
      <label>GPS coordinates<select value={draft.coordinates} onChange={event=>set('coordinates',event.target.value as CoordinatesFilter)}>
       <option value="">All retailers</option><option value="added">Coordinates added</option><option value="missing">Coordinates missing</option>
      </select></label>
     </div>
     <h3>Account and balance</h3>
     <div className="retailer-filter-grid">
      <label>Retailer status<select value={draft.showDeleted?'deleted':'active'} onChange={event=>set('showDeleted',event.target.value==='deleted')}><option value="active">Active retailers</option><option value="deleted">Deleted retailers</option></select>{draft.showDeleted&&deletedSummary&&<small>{deletedSummary}</small>}</label>
      <label>Balance above (Rs)<input inputMode="decimal" type="number" min="0" step="0.01" placeholder="Any balance" value={draft.min} onChange={event=>set('min',event.target.value)}/></label>
      <label>Debt age<select value={draft.age} onChange={event=>set('age',event.target.value)}><option value="0">All ages</option>{[30,60,90].map(days=><option key={days} value={days}>Over {days} days</option>)}</select></label>
      <label>Balance verification<select value={draft.verification} onChange={event=>set('verification',event.target.value as VerificationFilter)}><option value="">All retailers</option><option value="verified">Verified balance</option><option value="unverified">Not verified</option></select></label>
      <label>Entry type<select value={draft.entryType} onChange={event=>set('entryType',event.target.value as EntryTypeFilter)}>{entryOptions}</select></label>
      <label>Sort by<select value={draft.sort} onChange={event=>set('sort',event.target.value)}><option value="balance">Highest balance</option><option value="aging">Oldest debt first</option><option value="name">Retailer name</option></select></label>
     </div>
     <details className="retailer-filter-tags"><summary>Tags{draft.tags.length?` (${draft.tags.length} selected)`:''}</summary>
      {tagsError?<p role="alert">{tagsError} <button type="button" className="text-button" onClick={onRetryTags}>Retry</button></p>:!tagsLoaded?<p>Loading tags…</p>:<>
       {tags.length>8&&<label>Search tags<input value={tagSearch} onChange={event=>setTagSearch(event.target.value)}/></label>}
       <div className="chips">{visibleTags.map(tag=><button type="button" key={tag.id} className={draft.tags.includes(tag.id)?'chip active':'chip'} aria-pressed={draft.tags.includes(tag.id)} onClick={()=>setDraft(current=>({...current,tags:current.tags.includes(tag.id)?current.tags.filter(id=>id!==tag.id):[...current.tags,tag.id]}))}>{tag.name}</button>)}</div>
       {!visibleTags.length&&<p>{tagSearch?'No matching tags.':'No tags yet.'}</p>}
      </>}
     </details>
    </div>
    <footer><button type="button" className="secondary" onClick={()=>{setDraft(defaultRetailerFilters);setTagSearch('');}}>Reset filters</button><button type="submit" className="primary"><Check size={18}/> Apply filters</button></footer>
   </form>
  </section>
 </div>;
}
