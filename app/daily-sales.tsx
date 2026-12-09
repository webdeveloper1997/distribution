'use client';
import EntryAttribution from './entry-attribution';
import {useEffect,useRef,useState} from 'react';
import {doc,setDoc,updateDoc,onSnapshot} from '@/lib/firestore';
import {ArrowLeft,Check,Download,MessageCircle,Plus,Trash2} from 'lucide-react';
import {db,requireUserId} from '@/lib/firebase';
import {useAccount} from './auth-gate';
import {accountStorageKey} from '@/lib/account-access';
import {money} from '@/lib/ledger';
import {blankDraft,blankRow,dsrTotals,makeDSR,makeRow,readDSR,type DSR,type DSRDraft,type DSRRowInput} from '@/lib/dsr';
import {downloadImage,dsrImage} from '@/lib/dsr-image';
import {useAppNavigation} from './app-navigation';
import DSRWizard,{DSRTotals} from './dsr-wizard';
import DeleteDSR from './delete-dsr';
import {useReportPages} from '@/lib/use-report-pages';
const errorText=(e:unknown)=>e instanceof Error?e.message:'Could not save the report. Please try again.';
export default function DailySales(){
 const {scope}=useAccount();
 const draftKey=accountStorageKey(scope,'dsr-draft-v1');
 const {screen,navigate,back,dismiss,goBack}=useAppNavigation();
 const currentScreen=useRef(screen);currentScreen.current=screen;
 const lastReport=useRef<DSR|null>(null);
 const [notice,setNotice]=useState('');
 const editing=screen.dsrView==='draft',selected=screen.dsrReportId,rowOpen=screen.dsrRowOpen;
 const [draft,setDraft]=useState<DSRDraft|null>(null),[ready,setReady]=useState(false);
 const [error,setError]=useState(''),[storageStatus,setStorageStatus]=useState(''),[busy,setBusy]=useState(false),[filter,setFilter]=useState('');
 const {reports,loading,hasMore,error:loadError,cached,loadMore,refresh,remember,remove:removeReport}=useReportPages(filter,scope);
 const [selectedReport,setSelectedReport]=useState<DSR|null>(null),[reportLoading,setReportLoading]=useState(false);
 useEffect(()=>{setSelectedReport(null);if(!selected||editing){setReportLoading(false);return;}setReportLoading(true);return onSnapshot(doc(db,'dailySalesReports',selected),snapshot=>{const value=snapshot.exists()?readDSR(snapshot.data(),snapshot.id):null;setSelectedReport(value);setReportLoading(false);if(value)remember(value);else if(!snapshot.exists())removeReport(snapshot.id);},e=>{setError(errorText(e));setReportLoading(false);});},[selected,editing]);
 const [row,setRow]=useState<DSRRowInput>(blankRow),[rowIndex,setRowIndex]=useState<number|null>(null);
 const resume=useRef({step:0,rowStep:0,rowOpen:false});
 useEffect(()=>{try{const value=localStorage.getItem(draftKey);if(value){const saved=JSON.parse(value);if(saved&&typeof saved.id==='string'&&Array.isArray(saved.rows)&&typeof saved.date==='string'){
  const {deposited:_legacy,...current}=saved;setDraft(current);
  if(saved.editor){setRow(saved.editor.row??blankRow());setRowIndex(saved.editor.rowIndex??null);resume.current={step:Math.min(7,Math.max(0,Number(saved.editor.step)||0)),rowStep:Math.min(6,Math.max(0,Number(saved.editor.rowStep)||0)),rowOpen:!!saved.editor.rowOpen};}
 }}}catch{setError('The saved draft could not be opened.');}setReady(true);},[]);
 if(ready&&editing)resume.current={step:screen.dsrStep??0,rowStep:screen.dsrRowStep??0,rowOpen};
 useEffect(()=>{if(!ready)return;try{if(draft)localStorage.setItem(draftKey,JSON.stringify({...draft,editor:{row,rowIndex,...resume.current}}));else localStorage.removeItem(draftKey);setStorageStatus(draft?'Draft saved on this device':'');}catch{setStorageStatus('Keep this page open · device storage is unavailable.');}},[draft,ready,row,rowIndex,rowOpen,screen.dsrStep,screen.dsrRowStep]);
 useEffect(()=>{if(draft&&!busy&&reports.some(r=>r.id===draft.id)){setDraft(null);navigate({dsrView:'report',dsrReportId:draft.id,dsrRowOpen:false,dsrStep:0,dsrRowStep:0},true);}},[reports,draft,busy,navigate]);
 const found=selectedReport?.id===selected?selectedReport:reports.find(r=>r.id===selected);
 if(found)lastReport.current=found;
 const report=found??(screen.dsrDeleteOpen&&lastReport.current?.id===selected?lastReport.current:null);
 function deleted(id:string){removeReport(id);setSelectedReport(null);if(lastReport.current?.id===id)lastReport.current=null;setNotice('Report deleted.');const active=currentScreen.current;if(active.dsrReportId!==id)return;if(active.dsrDeleteOpen)goBack(2);else navigate({dsrView:'list',dsrReportId:null,dsrDeleteOpen:false},true);}
 function change<K extends keyof DSRDraft>(key:K,value:DSRDraft[K]){setDraft(d=>d?{...d,[key]:value}:d);}
 function openRow(index:number|null){if(!draft)return;if(index!==null)setRow({...draft.rows[index]});else if(rowIndex!==null)setRow(blankRow());setRowIndex(index);navigate({dsrRowOpen:true,dsrRowStep:0});}
 function saveRow(another:boolean){if(!draft)return;try{makeRow(row);const rows=[...draft.rows];if(rowIndex===null){if(rows.length>=50)throw Error('A report can contain up to 50 retailers.');rows.push({...row});}else rows[rowIndex]={...row};change('rows',rows);setRow(blankRow());setRowIndex(null);setError('');if(another&&rows.length<50)navigate({dsrRowStep:0},true);else dismiss();}catch(e){setError(errorText(e));}}
 async function submit(){if(!draft||busy)return;setError('');try{if(rowOpen)throw Error('Save the retailer first.');const value={...makeDSR(draft),createdBy:requireUserId()};const {id,...data}=value;setBusy(true);await setDoc(doc(db,'dailySalesReports',id),data);setSelectedReport(value);void refresh();navigate({dsrView:'report',dsrReportId:id,dsrRowOpen:false,dsrStep:0,dsrRowStep:0},true);setDraft(null);}catch(e){setError(errorText(e));}finally{setBusy(false);}}
 function start(){setError('');const saved={...resume.current};if(!draft){setDraft(blankDraft());resume.current={step:0,rowStep:0,rowOpen:false};}navigate({dsrView:'draft',dsrReportId:null,dsrRowOpen:false,dsrStep:draft?saved.step:0,dsrRowStep:0});if(draft&&saved.rowOpen)navigate({dsrRowOpen:true,dsrRowStep:saved.rowStep});}
 if(selected&&!editing&&reportLoading&&!report)return <p className="quiet">Loading report…</p>;
 if(selected&&!editing&&!reportLoading&&!report)return <div className="alert">This report is unavailable. {error}<button className="text-button" onClick={back}>All reports</button></div>;
 if(report&&!editing)return <><DSRView key={report.id} report={report} onBack={back} onDelete={()=>navigate({dsrDeleteOpen:true})}/>{screen.dsrDeleteOpen&&<DeleteDSR report={report} onDeleted={deleted}/>}</>;
 if(editing&&draft)return <DSRWizard draft={draft} row={row} rowIndex={rowIndex} busy={busy} error={error} storageStatus={storageStatus} onError={setError} onChange={change} onRowChange={setRow} onOpenRow={openRow} onSaveRow={saveRow} onSubmit={submit}/>;
 return <section className="dsr-section" aria-label="Daily sales reports">
  {loadError&&<div role="alert" className="alert">{loadError}<button className="text-button" onClick={refresh}>Retry</button></div>}
  {error&&<div role="alert" className="alert">{error}</div>}
  {notice&&<p className="dsr-delete-notice" role="status">{notice}</p>}

  <button className="primary full" onClick={start} disabled={!ready}><Plus size={18}/>{draft?'Continue saved draft':'New daily sales report'}</button>
  <label className="dsr-filter">Report date<input type="date" value={filter} onChange={e=>setFilter(e.target.value)}/></label>{filter&&<button className="text-button" onClick={()=>setFilter('')}>Show all dates</button>}
  <button className="text-button" disabled={loading} onClick={refresh}>Refresh reports</button>{cached&&<p className="quiet">Cached reports.</p>}
  <div className="dsr-list">{reports.filter(r=>!filter||r.date===filter).sort((a,b)=>b.date.localeCompare(a.date)||b.createdAt.localeCompare(a.createdAt)).map(r=><button className="dsr-report-card" key={r.id} onClick={()=>navigate({dsrView:'report',dsrReportId:r.id,dsrRowOpen:false})}><span className="dsr-card-heading"><strong dir="auto">{r.route}</strong><span className="chip">{r.reviewed?'Reviewed':'To review'}</span></span><span>{r.date} · {r.salesman} · {r.rows.length} retailers</span><EntryAttribution entry={r}/><b>Received Rs {money(dsrTotals(r).received)}</b></button>)}{!loading&&!reports.some(r=>!filter||r.date===filter)&&<p className="quiet">No reports yet{filter?' for this date':''}.</p>}</div>
 {loading&&<p className="quiet">Loading reports…</p>}{hasMore&&<button className="secondary full" disabled={loading} onClick={loadMore}>Show more reports</button>}
 </section>;
}
function DSRView({report,onBack,onDelete}:{report:DSR;onBack:()=>void;onDelete:()=>void}){
 const [image,setImage]=useState<{file:File;url:string}|null>(null),[error,setError]=useState(''),[hint,setHint]=useState(''),[busy,setBusy]=useState(false),[fallback,setFallback]=useState(false),[renderKey,setRenderKey]=useState(0);
 useEffect(()=>{let active=true,url='';setImage(null);setError('');dsrImage(report).then(file=>{if(!active)return;url=URL.createObjectURL(file);setImage({file,url});}).catch(e=>{if(active)setError(errorText(e));});return()=>{active=false;if(url)URL.revokeObjectURL(url);};},[report,renderKey]);
 async function share(){if(!image)return;setError('');setHint('');setFallback(false);try{if(navigator.canShare?.({files:[image.file]})&&navigator.share){setBusy(true);await navigator.share({files:[image.file],title:`DSR · ${report.route} · ${report.date}`});setHint('Report passed to the sharing menu.');}else{downloadImage(image.file);setFallback(true);setHint('Image downloaded. Open WhatsApp, choose your group or contact, and attach the downloaded DSR image.');}}catch(e){if(e instanceof Error&&e.name==='AbortError')return;setFallback(true);setError('File sharing is unavailable here. Download the image and attach it in WhatsApp.');}finally{setBusy(false);}}
 async function review(){setError('');setBusy(true);try{await updateDoc(doc(db,'dailySalesReports',report.id),{reviewed:!report.reviewed});}catch(e){setError(errorText(e));}finally{setBusy(false);}}
 return <div className="dsr-view"><button className="text-button" onClick={onBack}><ArrowLeft size={16}/> All reports</button><div className="dsr-panel"><h2 dir="auto">{report.route}</h2><p className="form-subtitle">{report.date} · {report.salesman} · <EntryAttribution entry={report}/></p><div className="dsr-buttons"><button className="primary dsr-whatsapp" disabled={!image||busy} onClick={share}><MessageCircle size={18}/> Share to WhatsApp</button><button className="secondary" disabled={!image} onClick={()=>image&&downloadImage(image.file)}><Download size={18}/> Download image</button></div>{error&&<div role="alert" className="alert">{error}</div>}{hint&&<p role="status" className="input-hint">{hint}</p>}{fallback&&<a className="secondary" href="https://wa.me/" target="_blank" rel="noreferrer">Open WhatsApp</a>}{!image&&error&&<button className="secondary" onClick={()=>setRenderKey(k=>k+1)}>Retry image</button>}<button className="text-button" disabled={busy} onClick={review}><Check size={16}/>{report.reviewed?'Reviewed · mark as pending':'Mark reviewed after entering accounts'}</button><p className="input-hint">Report only; retailer ledgers are unchanged.</p></div>
  <button className="dsr-delete-action" disabled={busy} onClick={onDelete}><Trash2 size={17}/> Delete report</button>
  <div className="dsr-preview">{image?<img src={image.url} alt={`Daily sales report for ${report.route}, ${report.date}, ${report.rows.length} retailers`}/>:!error&&<p className="quiet">Preparing report image…</p>}</div>
  <details className="dsr-panel"><summary>View report details as text</summary>{report.rows.map((r,i)=><div className="dsr-row-card" key={i}><h3 dir="auto">{i+1}. {r.name}</h3>{r.goods&&<p dir="auto">Goods: {r.goods}</p>}<p>Bill: Rs {money(r.bill)} · Cash: Rs {money(r.cash)} · Online: Rs {money(r.online)}</p><p>Reported balance: {r.balance===null?'Not provided':`Rs ${money(r.balance)}`}</p>{r.note&&<p dir="auto">{r.note}</p>}</div>)}<DSRTotals rows={report.rows} expenses={report.expenses} deposited={report.deposited} handedOver={report.handedOver}/><p dir="auto">Expenses: {report.expenseNote||'None'}</p></details>
 </div>;
}
