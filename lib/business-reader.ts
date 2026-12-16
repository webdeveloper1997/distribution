import {collection,documentId,getDocsFromServer,query,where,type QueryConstraint} from './firestore';
import {db} from './firebase';
import {decodeEntry} from './entry-document';
import {businessReport,type CatalogRow,type CostRow,type Purchase,type Spend} from './business-report';

async function read(name:string,...filters:QueryConstraint[]){
 const docs=await getDocsFromServer(query(collection(db,name),...filters));
 if(docs.metadata.hasPendingWrites)throw Error('Wait for changes to sync before refreshing.');
 return docs.docs;
}
export async function loadBusinessReport(from:string,to:string){
 const range=[where('date','>=',from),where('date','<=',to)];
 const [ledger,expenses,stock,purchases,customers,staff]=await Promise.all([
  read('entries',...range),read('expenses',...range),read('inventoryViews'),read('vendorEntries',...range),
  read('retailers',where('accountType','==','customer')),read('staffDirectory')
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
 return businessReport({entries,costs,expenses:expenses.map(d=>d.data() as Spend),purchases:purchases.map(d=>d.data() as Purchase),
  catalog:new Map(stock.map(d=>[d.id,d.data() as CatalogRow])),customers:new Set(customers.map(d=>d.id)),
  staff:new Map(staff.map(d=>[d.id,d.data().name as string]))});
}
export async function loadZicProducts(){
 const rows=await read('inventoryViews',where('brandId','==','zic'));
 return new Set(rows.map(d=>d.id));
}
