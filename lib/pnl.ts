import {addDays,type Entry} from './ledger';

export const pnlStart='2026-12-17';
export function adjustmentImpact(amount:number,vendor:boolean){
 return vendor?-amount:amount;
}
export function adjustmentLabel(amount:number,vendor:boolean,recognized?:boolean){
 return recognized?(adjustmentImpact(amount,vendor)>0?'Profit':'Loss'):'Balance only';
}
export function quarterSchedule(s:{from:string;to:string;confirmed:number|null;pnlTiming?:'end'|'monthly'}){
 if(!s.confirmed)return [];
 if(s.pnlTiming!=='monthly')return [{date:s.to,amount:s.confirmed}];
 const start=new Date(s.from+'T00:00:00Z');
 start.setUTCDate(1);
 const month=(n:number)=>new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+n,1)).toISOString().slice(0,10);
 if(month(2).slice(0,7)!==s.to.slice(0,7))throw Error('Monthly recognition requires three calendar months.');
 const third=Math.floor(s.confirmed/3);
 return [addDays(month(1),-1),addDays(month(2),-1),s.to].map((date,i)=>({date,amount:i===2?s.confirmed!-2*third:third}));
}
export function bookedAdjustment(e:Entry){
 return e.type==='adjustment'&&e.status==='approved'&&e.pnl===true&&!e.offsetId&&e.date>=pnlStart;
}
