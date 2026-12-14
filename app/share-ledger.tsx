'use client';
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {AccountIcon} from './account-tools';
import {Share2,X} from 'lucide-react';
import {today,type Entry,type Retailer,money} from '@/lib/ledger';
import {readBankStatement} from '@/lib/bank-statement-reader';
import {cashAccountName,type CashAccountId} from '@/lib/cash-accounts';
import {hasAdminPermissions} from '@/lib/account-access';
import {salesStatement,vendorStatement,statementBalanceType,type Archive,type Statement,type VendorRow} from '@/lib/account-statement';
import {accountIds} from '@/lib/retailer-merge';
import {readAccountArchives} from '@/lib/archive-reader';
import {readAllPages} from '@/lib/firestore-pages';
import {doc,getDocFromServer,where} from '@/lib/firestore';
import {db} from '@/lib/firebase';
import type {Vendor} from '@/lib/vendor-writes';
import {downloadStockExcel} from '@/lib/inventory-export';
import {statementFile} from '@/lib/statement-export';
import {validBusinessDate} from '@/lib/expenses';
import {useAccount} from './auth-gate';
import {useTagDialog} from './tag-chooser';

type Sales={account:Retailer;entries:Entry[];directory:ReadonlyMap<string,Retailer>;ready:boolean};
type Props=Sales|{vendor:Vendor}|{bank:CashAccountId;directory:ReadonlyMap<string,Retailer>};
export default function ShareLedger(props:Props){
 const [open,setOpen]=useState(false),{profile}=useAccount();
 if('bank' in props&&!hasAdminPermissions(profile.role))return null;
 return <><AccountIcon label="Share ledger" icon={Share2} onClick={()=>setOpen(true)}/>{open&&createPortal(<ShareDialog {...props} onClose={()=>setOpen(false)}/>,document.body)}</>;
}
function ShareDialog(props:Props&{onClose:()=>void}){
 const {testing}=useAccount(),panel=useRef<HTMLElement>(null),inFlight=useRef(false),active=useRef(true);
 const vendor='vendor' in props?props.vendor:undefined,account='account' in props?props.account:undefined;
 const [from,setFrom]=useState(account?.asOf||vendor?.openingDate||today().slice(0,7)+'-01'),[to,setTo]=useState(today);
 const [format,setFormat]=useState<'pdf'|'xlsx'>('pdf'),[output,setOutput]=useState<{file:File;s:Statement}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const ready='vendor' in props||'bank' in props||props.ready;
 const close=()=>{if(!inFlight.current)props.onClose();};useTagDialog(panel,close);
 useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
 function reset(){setOutput(null);setError('');setNotice('');}
 async function prepare(){
  if(inFlight.current)return;inFlight.current=true;setBusy(true);reset();
  try{
   let statement:Statement;
   if('bank' in props){
    statement=await readBankStatement(props.bank,from,to,props.directory,()=>active.current);
   }else if('vendor' in props){
    const v=props.vendor;
    const docs=await readAllPages('vendorEntries',[where('vendorId','==',v.id)],()=>active.current);
    const latest=await getDocFromServer(doc(db,'vendors',v.id));if(!latest.exists()||latest.data().version!==v.version)throw Error('The vendor account changed. Reopen its ledger and try again.');
    statement=vendorStatement(v,docs.map(d=>({...d.data(),id:d.id}) as VendorRow),from,to);
   }else{
    if(!props.ready)throw Error('Wait for the complete ledger to load.');
    const {account,directory}=props,ids=[...accountIds(account,directory)];
    let archives:Archive[]=[];
    if(account.accountType!=='customer'&&ids.some(id=>from<(directory.get(id)?.asOf??account.asOf))){
     const docs=await readAccountArchives(ids,()=>active.current);archives=docs.map(d=>({...d.data(),id:d.id}) as Archive);
    }
    statement=salesStatement(account,directory,props.entries,from,to,archives);
   }
   const file=await statementFile(statement,format,!!testing);if(active.current)setOutput({file,s:statement});
  }catch(e){if(active.current)setError((e as Error).message);}finally{inFlight.current=false;if(active.current)setBusy(false);}
 }
 async function share(file:File){
  if(inFlight.current)return;inFlight.current=true;setBusy(true);setError('');setNotice('');
  try{
   if(navigator.canShare?.({files:[file]}))await navigator.share({files:[file],title:'Account ledger'});
   else{downloadStockExcel(file);setNotice('File downloaded. Attach it as a document in any WhatsApp chat.');}
  }catch(e){if((e as Error).name!=='AbortError')setError('Sharing failed. Use Download to attach the file in WhatsApp.');}
  finally{inFlight.current=false;if(active.current)setBusy(false);}
 }
 return <div className="form-backdrop ledger-export-backdrop" onClick={e=>e.stopPropagation()}><section ref={panel} className="form-sheet ledger-export-sheet" role="dialog" aria-modal="true" aria-label="Share account ledger"><header className="form-heading"><h2>Share ledger</h2><button className="icon-button" aria-label="Close ledger export" disabled={busy} onClick={close}><X/></button></header><strong>{'bank' in props?'Bank / Cash account':vendor?'Vendor':account?.accountType==='customer'?'Customer':'Retailer'} · {'bank' in props?cashAccountName(props.bank):vendor?.name??account?.name}</strong>
 <div className="ledger-export-dates"><label>From<input type="date" value={from} max={to} disabled={busy} onChange={e=>{reset();setFrom(e.target.value);}}/></label><label>To<input type="date" value={to} min={from} max={today()} disabled={busy} onChange={e=>{reset();setTo(e.target.value);}}/></label></div>
 <label>File format<select value={format} disabled={busy} onChange={e=>{reset();setFormat(e.target.value as 'pdf'|'xlsx');}}><option value="pdf">PDF</option><option value="xlsx">Excel (.xlsx)</option></select></label>
 {error&&<p className="alert" role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}{!ready&&<p>Waiting for the full account ledger to load…</p>}
 {output?<>{output.s.includesPending&&<p className="pending-notice">Includes pending receipts.</p>}<p>{output.s.rows.length} entries · Closing balance PKR {money(Math.abs(output.s.closing))} · {statementBalanceType(output.s.closing,output.s.kind)}</p><button className="primary full" disabled={busy} onClick={()=>void share(output.file)}><Share2 size={18}/>Share {format==='pdf'?'PDF':'Excel'} with anyone</button><small>Choose WhatsApp and select a chat.</small><button className="text-button" onClick={()=>downloadStockExcel(output.file)}>Download file</button></>:<button className="primary full" disabled={busy||!ready||!validBusinessDate(from)||!validBusinessDate(to)||from>to} onClick={()=>void prepare()}>{busy?'Preparing ledger…':'Prepare '+(format==='pdf'?'PDF':'Excel')}</button>}
 </section></div>;
}
