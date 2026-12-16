import {doc,serverTimestamp,runTransaction,collection,documentId,getDocsFromServer,query,where,type QueryConstraint} from './firestore';
import {db} from './firebase';
import {decodeEntry} from './entry-document';
import {type CostRow} from './business-report';

import {checkPlan,type Plan,type Source} from './management';
import {today,type Retailer,type Entry} from './ledger';
import type {InventoryProduct} from './inventory';

async function read(name:string,...filters:QueryConstraint[]){
 const docs=await getDocsFromServer(query(collection(db,name),...filters));
 if(docs.metadata.hasPendingWrites)throw Error('Wait for changes to sync before refreshing.');
 return docs.docs;
}
export async function loadBusinessReport(from:string,to:string,history:Entry[],directory:Map<string,Retailer>):Promise<Source>{
 const range=[where('date','>=',from),where('date','<=',to)];
 const [ledger,expenses,stock,purchases,customers,staff,plans,vendors,cash,bank]=await Promise.all([
  read('entries',...range),read('expenses',...range),read('inventoryProducts'),read('vendorEntries'),
  read('retailers',where('accountType','==','customer')),read('staffDirectory'),read('analyticsPlans'),read('vendors'),read('cashAccounts'),read('financeAccounts',where('group','==','bank'))
 ]);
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
 return {from,to,history,directory,now:today(),entries,costs,stock:products,
  cash:cash.reduce((a,d)=>a+(d.data().balance??0),0),bank:bank.map(d=>d.data() as Source['bank'][number]),
  plans:plans.map(d=>({id:d.id,version:d.data().version,plan:checkPlan(d.id,JSON.parse(d.data().body))})),
  vendors:vendors.map(d=>({...d.data(),id:d.id} as Source['vendors'][number])),
  expenses:expenses.map(d=>({...d.data(),id:d.id} as Source['expenses'][number])),
  purchases:purchases.map(d=>({...d.data(),id:d.id} as Source['purchases'][number])),
  catalog:new Map(products.map(p=>[p.id,p])),customers:new Set(customers.map(d=>d.id)),
  staff:new Map(staff.map(d=>[d.id,d.data().name as string]))};
}

export async function savePlan(uid:string,id:string,plan:Plan,version:number){
 const body=JSON.stringify(checkPlan(id,plan));
 if(body.length>60000)throw Error('Split the rate sheet into smaller periods.');
 const ref=doc(db,'analyticsPlans',id);
 await runTransaction(db,async tx=>{
  const old=await tx.get(ref);
  if((old.data()?.version??0)!==version)throw Error('This record changed. Refresh before saving again.');
  tx.set(ref,{by:uid,body,version:version+1,at:serverTimestamp()});
 });
}
export async function loadZicProducts(){
 const rows=await read('inventoryViews',where('brandId','==','zic'));
 return new Set(rows.map(d=>d.id));
}
