import {collection,getDocsFromServer,query,type Firestore,documentId,where,type QueryConstraint,type QueryDocumentSnapshot} from './firestore';
import {decodeEntry} from './entry-document';
import type {CostRow} from './business-report';
import type {Expense} from './expenses';
import {checkPlan,type Source,type Saved} from './management';
import {today,type Retailer,type Entry} from './ledger';
import type {InventoryProduct} from './inventory';

export async function readReportRows(db:Firestore,name:string,...filters:QueryConstraint[]){
 const docs=await getDocsFromServer(query(collection(db,name),...filters));
 if(docs.metadata.hasPendingWrites)throw Error('Wait for changes to sync before refreshing.');
 return docs.docs;
}

type Read=(name:string,...filters:QueryConstraint[])=>Promise<QueryDocumentSnapshot[]>;
export function vendorWindow(from:string,to:string,plans:Saved[]){
 for(const {plan} of plans){
  if(plan.type!=='scheme'||plan.terms.basis!=='Purchases')continue;
  if(plan.terms.from<from)from=plan.terms.from;
  if(plan.terms.to>to)to=plan.terms.to;
 }
 return {from,to};
}
const range=(from:string,to:string)=>[where('date','>=',from),where('date','<=',to)];
const vendorRows=(docs:QueryDocumentSnapshot[])=>docs.map(d=>({...d.data(),id:d.id} as Source['purchases'][number]));

async function core(from:string,to:string,read:Read){
 const plansReady=read('analyticsPlans').then(rows=>rows.map(d=>({
  id:d.id,version:d.data().version,plan:checkPlan(d.id,JSON.parse(d.data().body))
 })));
 const vendorReady=plansReady.then(plans=>{
  const window=vendorWindow(from,to,plans);
  return read('vendorEntries',...range(window.from,window.to));
 });
 const [ledger,expenses,stock,purchases,customers,plans,expenseCategories]=await Promise.all([
  read('entries',...range(from,to)),read('expenses',...range(from,to)),read('inventoryProducts'),vendorReady,
  read('retailers',where('accountType','==','customer')),plansReady,read('expenseCategories')
 ]);
 const categoryNames=new Map(expenseCategories.map(d=>[d.id,d.data().name as string]));
 const entries=ledger.map(d=>decodeEntry(d.data(),d.id));
 const costs=new Map<string,CostRow>();
 for(const returns of [false,true]){
  const ids=entries.filter(e=>e.status==='approved'&&(returns?e.type==='sale-return':e.type==='sale'||e.type==='cash-sale')).map(e=>e.id);
  for(let i=0;i<ids.length;i+=30){
   const chunk=await read(returns?'saleReturnCosts':'saleCosts',where(documentId(),'in',ids.slice(i,i+30)));
   for(const d of chunk)costs.set(d.id,d.data() as CostRow);
  }
 }
 const products=stock.map(d=>({...d.data(),id:d.id} as InventoryProduct));
 return {from,to,now:today(),entries,costs,stock:products,plans,
  expenses:expenses.map(d=>{
   const expense=d.data() as Expense;
   return {...expense,id:d.id,categoryName:categoryNames.get(expense.categoryId)||expense.categoryName};
  }),
  purchases:vendorRows(purchases),catalog:new Map(products.map(p=>[p.id,p])),customers:new Set(customers.map(d=>d.id))};
}

// Each promise belongs to one mounted dashboard and one explicit refresh.
// Reuse in-flight requests as well as completed reads. Never cache a failure.
function once<T>(fn:()=>Promise<T>){
 let pending:Promise<T>|undefined;
 return ()=>pending??=fn().catch(e=>{pending=undefined;throw e;});
}
export function reportGroup(view:string){
 return ['Targets','Supply','Cash','Team','Credit'].includes(view)?view:'Core';
}
export function reportSession(from:string,to:string,read:Read){
 const base=once(()=>core(from,to,read));
 const vendors=once(async()=> (await read('vendors')).map(d=>({...d.data(),id:d.id} as Source['vendors'][number])));
 const staff=once(async()=>new Map((await read('staffDirectory')).map(d=>[d.id,d.data().name as string])));
 const balances=once(async()=>{
  const [cash,bank]=await Promise.all([read('cashAccounts'),read('financeAccounts',where('group','==','bank'))]);
  return {cash:cash.reduce((a,d)=>a+(d.data().balance??0),0),bank:bank.map(d=>d.data() as Source['bank'][number])};
 });
 // The editor can change the supplier and quarter before saving. Load every
 // purchase for it, retaining all in-period vendor payments and adjustments.
 let complete:Source['purchases']|undefined;
 const expanded=once(async()=>{
  const [data,all]=await Promise.all([base(),read('vendorEntries',where('kind','==','purchase'))]);
  const rows=new Map(vendorRows(all).map(p=>[p.id,p]));
  for(const p of data.purchases)rows.set(p.id,p);
  complete=[...rows.values()];
  return complete;
 });
 let saved:Saved[]|undefined;
 return {
  update(plans:Saved[]){
   const latest=new Map(saved?.map(p=>[p.id,p]));
   for(const plan of plans)if((latest.get(plan.id)?.version??-1)<plan.version)latest.set(plan.id,plan);
   saved=[...latest.values()];
  },
  current(data:Source){
   return {...data,plans:saved??data.plans,purchases:complete??data.purchases};
  },
  async load(view:string,history:Entry[],directory:Map<string,Retailer>):Promise<Source>{
   const [data,people,suppliers,accounts]=await Promise.all([
    base(),view==='Team'?staff():new Map<string,string>(),
    ['Supply','Targets','Cash'].includes(view)?vendors():[],
    view==='Cash'?balances():{cash:0,bank:[]},
    view==='Targets'?expanded():undefined
   ]);
   return {...data,...accounts,history,directory,purchases:complete??data.purchases,plans:saved??data.plans,staff:people,vendors:suppliers};
  }
 };
}
