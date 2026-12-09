'use client';
import {useState,useEffect} from 'react';
export default function ApprovalProgress({message}:{message:string}){
 const [seconds,setSeconds]=useState(0);
 useEffect(()=>{const start=Date.now(),timer=setInterval(()=>setSeconds(Math.floor((Date.now()-start)/1000)),1000);return()=>clearInterval(timer);},[]);
 const count=message.match(/Confirming entry (\d+) of (\d+)/),completed=count?Number(count[1])-1:0,total=count?Number(count[2]):0;
 const remaining=completed>0&&seconds>1?Math.ceil(seconds*(total-completed)/completed):null;
 return <div className="approval-progress"><i aria-hidden="true" style={completed?{animation:'none',border:'none',background:`conic-gradient(#d6f49c ${completed*100/total}%,#ffffff55 0)`,maskImage:'radial-gradient(transparent 54%, black 56%)'}:undefined}/><strong role="status">{message}</strong><small>{seconds}s elapsed{remaining!==null&&' · about '+remaining+'s for remaining entries'}</small></div>;
}
