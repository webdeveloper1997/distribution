'use client';
import {useState} from 'react';
import {CheckCircle2,LoaderCircle,LocateFixed} from 'lucide-react';

export default function LocationField({value,onChange,coordinatesOnly=false,onWaiting}:{value:string;onChange:(value:string)=>void;coordinatesOnly?:boolean;onWaiting?:(waiting:boolean)=>void}){
 const [state,setState]=useState<'idle'|'waiting'|'success'|'settings'|'retry'>('idle');
 function fetchCoordinates(){
  if(!navigator.geolocation){setState('settings');return;}
  setState('waiting');
  onWaiting?.(true);
  navigator.geolocation.getCurrentPosition(position=>{
   onChange(position.coords.latitude.toFixed(6)+', '+position.coords.longitude.toFixed(6));
   setState('success');
   onWaiting?.(false);
  },error=>{setState(error.code===1||error.code===2?'settings':'retry');onWaiting?.(false);},{enableHighAccuracy:true,timeout:20000,maximumAge:0});
 }
 return <div className="location-field">
  <label>{coordinatesOnly?'Latitude, longitude':'Shop location'}<input value={value} onChange={e=>{onChange(e.target.value);setState('idle');}} disabled={state==='waiting'} placeholder={coordinatesOnly?'33.693800, 73.065200':'Address, landmark or coordinates'} maxLength={coordinatesOnly?100:1000} dir={coordinatesOnly?'ltr':undefined}/></label>
  <button type="button" className="secondary full" disabled={state==='waiting'} onClick={fetchCoordinates}>
   {state==='waiting'?<LoaderCircle size={17} className="spin" aria-hidden="true"/>:<LocateFixed size={17} aria-hidden="true"/>}
   {state==='waiting'?'Waiting for coordinates…':'Fetch current location coordinates'}
  </button>
  <div aria-live="polite">
   {state==='success'&&<p className="location-success"><CheckCircle2 size={17}/> Coordinates captured successfully</p>}
   {state==='retry'&&<p className="input-hint">Location took too long. Try again where your device has a clear GPS signal, or enter {coordinatesOnly?'the coordinates':'the address'}.</p>}
   {state==='settings'&&<div className="location-help"><strong>Enable location in Settings</strong><p>Turn on Location Services in your device settings. Then open this site’s browser permissions and allow Location. Return here and fetch again, or enter {coordinatesOnly?'the coordinates':'the address'} manually.</p></div>}
  </div>
 </div>;
}
