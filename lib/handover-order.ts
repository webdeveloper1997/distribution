const pakistanTime={timeZone:'Asia/Karachi'} as const;
function milliseconds(value:unknown){
 if(typeof value==='string')return Date.parse(value);
 if(value&&typeof value==='object'&&'seconds' in value){
  const nanoseconds='nanoseconds' in value?Number(value.nanoseconds):0;
  return Number(value.seconds)*1000+nanoseconds/1e6;
 }
 return NaN;
}
export function handoverTime(value:unknown){
 const time=milliseconds(value);
 return Number.isFinite(time)?new Intl.DateTimeFormat('en-GB',{...pakistanTime,dateStyle:'medium',timeStyle:'short'}).format(new Date(time)):'Syncing time…';
}
export function handoverDate(value:unknown){
 const time=milliseconds(value);
 return Number.isFinite(time)?new Intl.DateTimeFormat('en-CA',{...pakistanTime,year:'numeric',month:'2-digit',day:'2-digit'}).format(time):'';
}
export function newestHandoverFirst(a:{id:string;date:string;time:unknown},b:{id:string;date:string;time:unknown}){
 return b.date.localeCompare(a.date)||(milliseconds(b.time)||0)-(milliseconds(a.time)||0)||b.id.localeCompare(a.id);
}
