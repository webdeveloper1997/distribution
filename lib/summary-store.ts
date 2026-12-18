import {collection,count,doc,getAggregateFromServer,getDocFromServer,getDocsFromServer,limit,orderBy,query,runTransaction,serverTimestamp,sum,type Firestore} from './firestore';
import {buildSummary,decodeSummary,encodeSummary,type Summary} from './analytics-summary';
import {reportSession,readReportRows} from './report-session';
import type {Entry,Retailer} from './ledger';

async function digest(value:string){
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
 return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
}
// All application entry writes advance ledgerUpdatedAt in the same commit.
// Expenses use client dates, so detect changes by monotonic version sums.
async function fingerprint(db:Firestore,from:string,to:string,history:Entry[],directory:Map<string,Retailer>){
 async function latest(name:string,key:string){
  const q=await getDocsFromServer(query(collection(db,name),orderBy(key,'desc'),limit(1)));
  if(q.metadata.hasPendingWrites)throw Error('Pending change');
  const row=q.docs[0],stamp=row?.data()[key];
  if(row&&!Number.isInteger(stamp?.seconds))throw Error('Cannot verify timestamp');
  return row?[row.id,stamp.seconds,stamp.nanoseconds]:null;
 }
 const versions=async(name:string)=>(await getAggregateFromServer(collection(db,name),{n:count(),v:sum('version')})).data();
 const size=async(name:string)=>(await getAggregateFromServer(collection(db,name),{n:count()})).data().n;
 const staff=await readReportRows(db,'staffDirectory');
 const checks=await Promise.all([latest('retailers','ledgerUpdatedAt'),latest('saleCosts','updatedAt'),latest('saleReturnCosts','createdAt'),
  versions('expenses'),versions('inventoryProducts'),versions('analyticsPlans'),size('vendorEntries'),size('entries'),
  latest('expenseCategories','updatedAt')]);
 // Bind the copy to the loaded ledger too. Backfills, offline changes and
 // different customer classifications cannot silently reuse a previous copy.
 const entries=history.map(e=>[e.id,e.pnl,e.status,e.type,e.date,e.retailerId,e.amount,e.itemsJson,e.returnInfo,e.createdBy,e.createdName,e.submittedBy]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])));
 const customers=[...directory.values()].filter(r=>r.accountType==='customer').map(r=>r.id).sort();
 const archived=[...directory.values()].filter(r=>r.deletedAt||r.mergedInto).map(r=>[r.id,!!r.deletedAt,r.mergedInto]).sort();
 return digest(JSON.stringify([4,archived,from,to,checks,staff.map(s=>[s.id,s.data().name]),entries,customers]));
}
type Options={from:string;to:string;history:Entry[];directory:Map<string,Retailer>;uid:string;admin:boolean;force?:boolean};
export async function loadSummary(db:Firestore,o:Options):Promise<{summary:Summary;mode:'stored'|'rebuilt'|'direct'}>{
 const {from,to,history,directory}=o;
 const ref=doc(db,'analyticsSummaries',from+'_'+to);
 const stamp=()=>fingerprint(db,from,to,history,directory);
 const calculate=async()=>{
  const session=reportSession(from,to,(name,...filters)=>readReportRows(db,name,...filters));
  return buildSummary(await session.load('Team',history,directory));
 };
 let before:string,version:number;
 try{
  const [snapshot,key]=await Promise.all([getDocFromServer(ref),stamp()]);
  const data=snapshot.data();
  before=key;version=data?.version??0;
  if(!o.force&&data&&!snapshot.metadata.hasPendingWrites){
   try{
    const {body,hash}=data;
    if(typeof body==='string'&&hash===await digest(key+body))return {summary:decodeSummary(body,history),mode:'stored'};
   }catch{/* Never show a partial or unreadable copy. */}
  }
 }catch{return {summary:await calculate(),mode:'direct'};}
 const summary=await calculate();
 const after=await stamp().catch(()=>null);
 if(after&&after!==before)throw Error('Records changed during calculation. Refresh for a consistent report.');
 if(!o.admin||!after)return {summary,mode:'direct'};
 try{
  const body=encodeSummary(summary);
  if(new TextEncoder().encode(body).length>700000)return {summary,mode:'direct'};
  decodeSummary(body,history);
  const hash=await digest(before+body);
  await runTransaction(db,async tx=>{
   const current=(await tx.get(ref)).data();
   if((current?.version??0)!==version||current?.hash===hash)return;
   tx.set(ref,{version:version+1,body,hash,by:o.uid,at:serverTimestamp()});
  });
  return {summary,mode:'rebuilt'};
 }catch{return {summary,mode:'direct'};}
}
