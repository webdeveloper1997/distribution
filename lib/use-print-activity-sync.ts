'use client';
import {useEffect} from 'react';
import {db} from './firebase';
import {savePrintEvent} from './print-activity-writes';
import {readPrintOutbox,acknowledgePrintEvent} from './printing/print-activity';
export const PRINT_ACTIVITY_CHANGED='print-activity-pending';
export function usePrintActivitySync(scope:string,uid:string){useEffect(()=>{let active=true,running=false;async function flush(){if(running||!navigator.onLine)return;running=true;try{while(active&&navigator.onLine){const event=readPrintOutbox(scope)[0];if(!event)break;if(event.actorUid!==uid)throw Error('Print activity account mismatch.');await savePrintEvent(db,uid,event);if(!active)break;acknowledgePrintEvent(scope,event.id);}}catch{/* The durable outbox is retained for the next online/focus event. */}finally{running=false;}}const trigger=()=>{void flush();};trigger();window.addEventListener('online',trigger);window.addEventListener('focus',trigger);window.addEventListener(PRINT_ACTIVITY_CHANGED,trigger);return()=>{active=false;window.removeEventListener('online',trigger);window.removeEventListener('focus',trigger);window.removeEventListener(PRINT_ACTIVITY_CHANGED,trigger);};},[scope,uid]);}
