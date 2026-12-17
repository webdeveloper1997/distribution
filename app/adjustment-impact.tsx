import {adjustmentLabel,pnlStart} from '@/lib/pnl';
export function AdjustmentImpact({value,change,date,decrease,vendor=false,locked=false}:{
 value:string;change:(s:string)=>void;date:string;decrease:boolean;vendor?:boolean;locked?:boolean;
}){
 const outcome=adjustmentLabel(decrease?-1:1,vendor,true);
 return <><label>Profit and loss treatment
 <select required disabled={locked} value={value} onChange={e=>change(e.target.value)}>
 <option value="" disabled>Choose treatment</option>
 <option value="post" disabled={date<pnlStart}>Record {outcome.toLowerCase()}{decrease?(vendor?' · supplier waiver':' · debt waived'):''}</option>
 <option value="balance">Balance only · correction</option>
 </select></label>
 {date<pnlStart&&<p>Adjustments before 17 December 2026 are balance only.</p>}
 {vendor&&<p className="input-hint">For an incentive already booked in Targets, choose balance only to avoid double counting.</p>}</>;
}
