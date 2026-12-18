'use client';
import {useMemo} from 'react';
import {Store} from 'lucide-react';
import type {Entry,Retailer} from '@/lib/ledger';
import {retailerCoverage} from '@/lib/retailer-coverage';

export default function RetailerCoverage({entries,directory,from,to,ready}:{entries:Entry[];directory:ReadonlyMap<string,Retailer>;from:string;to:string;ready:boolean}){
 const coverage=useMemo(()=>ready?retailerCoverage(entries,directory,from,to):null,[ready,entries,directory,from,to]);
 const percent=coverage?.active?coverage.touched*100/coverage.active:0;
 const rows=coverage?[
  ['Sale only',coverage.saleOnly],['Recovery only',coverage.recoveryOnly],
  ['Sale and recovery',coverage.both],['No sale or recovery',coverage.untouched]
 ] as const:[];
 return <article className="retailer-coverage" aria-label="Retailer coverage">
  <header><span className="coverage-icon"><Store size={20} aria-hidden="true"/></span><div><h3>Retailer coverage</h3><p>Approved sales and recoveries</p></div></header>
  {coverage?<><div className="coverage-total"><span><strong>{coverage.touched}</strong> of {coverage.active} active retailers reached</span>
   <b>{percent.toLocaleString('en-PK',{maximumFractionDigits:1})}%</b></div>
   <div className="coverage-track" aria-hidden="true"><span style={{width:percent+'%'}}/></div>
   <dl>{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></>
   :<p role="status">Waiting for the retailer ledger to sync…</p>}
 </article>;
}
