import {money} from '@/lib/ledger';
export const litres=(ml:number)=>(ml/1000).toLocaleString('en-PK',{maximumFractionDigits:3})+' L';
export const rs=(n:number|null)=>n===null?'Under review':(n<0?'−Rs. ':'Rs. ')+money(Math.abs(n));
export function Lines({rows}:{rows:[string,number|null][]}){
 return <div>{rows.map(([key,value])=><div className="biz-line" key={key}><span>{key}</span><b>{rs(value)}</b></div>)}</div>;
}
export function Bars({title,rows,format=rs}:{title:string;rows:[string,number][];format?:(v:number)=>string}){
 const max=Math.max(1,...rows.map(([,v])=>Math.abs(v)));
 return <article><h3>{title}</h3>{!rows.length&&<p>No activity in this period.</p>}{rows.map(([name,value],i)=><div key={i} className="biz-bar"><div className="biz-line"><span>{name}</span><b>{format(value)}</b></div><div><i style={{width:Math.abs(value)*100/max+'%',background:value<0?'#b64337':undefined}}/></div></div>)}</article>;
}
