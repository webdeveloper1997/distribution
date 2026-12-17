'use client';
import {useState} from 'react';
import {CheckCircle2,LoaderCircle,LocateFixed} from 'lucide-react';

export default function LocationField({value,onChange}:{value:string;onChange:(value:string)=>void}){
 const [state,setState]=useState<'idle'|'waiting'|'success'|'settings'|'retry'>('idle');
 function fetchCoordinates(){
  if(!navigator.geolocation){setState('settings');return;}
  setState('waiting');
  navigator.geolocation.getCurrentPosition(position=>{
   onChange(position.coords.latitude.toFixed(6)+', '+position.coords.longitude.toFixed(6));
   setState('success');
  },error=>setState(error.code===1||error.code===2?'settings':'retry'),{enableHighAccuracy:true,timeout:20000,maximumAge:0});
 }
 return <div className="location-field">
  <label>Shop location<input value={value} onChange={e=>{onChange(e.target.value);setState('idle');}} disabled={state==='waiting'} placeholder="Address, landmark or coordinates" maxLength={1000}/></label>
  <button type="button" className="secondary full" disabled={state==='waiting'} onClick={fetchCoordinates}>
   {state==='waiting'?<LoaderCircle size={17} className="spin" aria-hidden="true"/>:<LocateFixed size={17} aria-hidden="true"/>}
   {state==='waiting'?'Waiting for coordinates…':'Fetch current location coordinates'}
  </button>
  <div aria-live="polite">
   {state==='success'&&<p className="location-success"><CheckCircle2 size={17}/> Coordinates captured successfully</p>}
   {state==='retry'&&<p className="input-hint">Location took too long. Try again where your device has a clear GPS signal, or enter the address.</p>}
   {state==='settings'&&<div className="location-help"><strong>Enable location in Settings</strong><p>Turn on Location Services in your device settings. Then open this site’s browser permissions and allow Location. Return here and fetch again, or enter the address manually.</p></div>}
  </div>
 </div>;
}
