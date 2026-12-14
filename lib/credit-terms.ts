// The following calendar month, clamped to its last day.
export function moveCreditMonth(date:string,months:number){
 const [year,month,day]=date.split('-').map(Number);
 const last=new Date(Date.UTC(year,month+months,0)).getUTCDate();
 return new Date(Date.UTC(year,month-1+months,Math.min(day,last))).toISOString().slice(0,10);
}
export const creditDueDate=(saleDate:string)=>moveCreditMonth(saleDate,1);
