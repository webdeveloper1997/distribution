export const PRESENCE_INTERVAL_MS=5*60*1000;
type ReporterOptions={canReport:()=>boolean;report:(stillActive:()=>boolean)=>Promise<boolean>;now:()=>number;readLastSuccess:()=>number;saveLastSuccess:(time:number)=>void;withLock?:(work:()=>Promise<void>)=>Promise<void>};
// Successful server contacts alone advance the cooldown. Events never queue pings.
export function presenceReporter(options:ReporterOptions){
 let active=true,running=false,lastSuccess=0;
 const canReport=()=>active&&options.canReport();
 async function work(){
  if(!canReport())return;
  let shared=0;try{shared=options.readLastSuccess();}catch{}
  const previous=Math.max(lastSuccess,shared),now=options.now();
  if(previous>0&&now>=previous&&now-previous<PRESENCE_INTERVAL_MS)return;
  if(!await options.report(canReport))return;
  lastSuccess=options.now();try{options.saveLastSuccess(lastSuccess);}catch{}
 }
 return {
  async tick(){if(running||!canReport())return;running=true;try{if(options.withLock)await options.withLock(work);else await work();}catch{/* Presence failures never interrupt accounting or block offline work. */}finally{running=false;}},
  stop(){active=false;},
 };
}
export function presenceTime(value:unknown){
 if(!value||typeof value!=='object')return null;
 const seconds=(value as {seconds?:unknown}).seconds;
 return typeof seconds==='number'&&Number.isFinite(seconds)?seconds*1000:null;
}
export function formatPresenceTime(value:unknown){const time=presenceTime(value);return time===null?'Not reported yet':new Intl.DateTimeFormat('en-PK',{timeZone:'Asia/Karachi',dateStyle:'medium',timeStyle:'short'}).format(time);}
