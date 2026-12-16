import {postTransaction} from './post-transaction';
import {officeAfter} from './stock-locations';
import {returnEffect} from './sale-return';
import {isCustomer} from './customers';
import {saleTotal} from './sale-discount';
import {appendNumberClaim} from './number-claims';
import {recorderName} from './document-numbers';
import {hasAdminPermissions} from './account-access';
import {collection,doc,runTransaction,serverTimestamp,type Firestore,type Transaction} from './firestore';
import {inventoryView,type InventoryProduct} from './inventory';
import {averageCost,productBook} from './trade-stock';
import {appendFifo,consumeFifo,restoreFifo,stockPieces,tradeTotal,makeTradeLine,type FifoAllocation,type FifoBook,type TradeLine} from './stock-trade';
import {decodeEntry,encodeEntry} from './entry-document';
import {validateVisit} from './retailer-visit';
import {appendReceiptAccounts,appendVisitAccounts} from './cash-account-writes';
import {ledgerVersion} from './ledger-sync';
import {sameEntryVersion,correctedEntry} from './entry-edit';
import {canCorrect} from './verification';
import {today,type Entry} from './ledger';
export type BalanceContext={before:number;checks:{id:string;version:string}[]};
export async function checkBalance(tx:Transaction,db:Firestore,context:BalanceContext){const snapshots=await Promise.all(context.checks.map(check=>tx.get(doc(db,'retailers',check.id))));for(const [index,check] of context.checks.entries()){const snapshot=snapshots[index];if(!snapshot.exists()||ledgerVersion(snapshot.data().ledgerUpdatedAt)!==check.version)throw Error('The retailer ledger changed. Wait for sync and reopen this form.');}}
export function balanceEffect(entry:Entry){return entry.status==='pending'||entry.status==='cancelled'?0:entry.type==='sale'?entry.amount:entry.type==='recovery'?-entry.amount:entry.type==='adjustment'?entry.amount:returnEffect(entry);}
export function stockOperation(tx:Transaction,db:Firestore,uid:string,id:string,kind:string,products:Map<string,InventoryProduct>,books:Map<string,FifoBook>,extra:Record<string,unknown>={},officeDeltas:ReadonlyMap<string,number>=new Map()){
 const states:Record<string,unknown>={};
 for(const [productId,book] of books){const {id:_,...before}=products.get(productId)!,after={...before,...(before.officePieces!==undefined||officeDeltas.has(productId)?{officePieces:officeAfter(before,stockPieces(book),officeDeltas.get(productId)??0)}:{}),fifo:book,quantityPieces:stockPieces(book),costPaisa:averageCost(book),costBasis:'piece' as const,inventoryVerified:false,version:before.version+1,lastMovementId:id,operationTradeId:id,updatedAt:serverTimestamp(),updatedBy:uid};states[productId]={before,after};tx.set(doc(db,'inventoryProducts',productId),after);const {id:_viewId,...view}=inventoryView({id:productId,...after});tx.set(doc(db,'inventoryViews',productId),view);}
 tx.set(doc(db,'inventoryOperations',id),{kind,products:states,productIds:[...books.keys()],...extra,createdBy:uid,createdAt:serverTimestamp()});
}
export async function saveStockSale(db:Firestore,uid:string,input:Entry,expected:Entry|null,context:BalanceContext,recovery?:Entry,onlineRecovery?:Entry,outer?:import('./firestore').Transaction){
 if(input.date<'2026-11-28'||input.date>today()||!['sale','cash-sale'].includes(input.type))throw Error('Choose a stock-sale date on or after 28 November 2026, no later than today.');
 if(onlineRecovery&&!recovery)throw Error('The cash part of this recovery is missing.');
 if(recovery){if(expected)throw Error('Edit each saved entry separately.');validateVisit(input,recovery,onlineRecovery);}
 const operationId=doc(collection(db,'inventoryOperations')).id;
 await postTransaction(outer,db,async tx=>{
  const ref=doc(db,'entries',input.id),[profile,account,snapshot,recoverySnapshot,onlineSnapshot]=await Promise.all([tx.get(doc(db,'users',uid)),tx.get(doc(db,'retailers',input.retailerId)),tx.get(ref),recovery?tx.get(doc(db,'entries',recovery.id)):Promise.resolve(null),onlineRecovery?tx.get(doc(db,'entries',onlineRecovery.id)):Promise.resolve(null)]);
  if(!profile.data()?.active)throw Error('An active account is required.');const role=profile.data()!.role;if(!account.exists())throw Error('Account unavailable.');if(isCustomer(account.data() as {accountType?:'customer'})&&(!hasAdminPermissions(role)))throw Error('Only admin and accountant can post customer sales.');if(recovery&&!hasAdminPermissions(role))throw Error('Use pending visit submission for salesperson entries.');
  const current=snapshot.exists()?decodeEntry(snapshot.data(),snapshot.id):null;
  if(current?.returnLockId)throw Error('This invoice has return history. Record a separate correction instead of editing its stock.');
  if(expected?(!current||!sameEntryVersion(current,expected)):!!current)throw Error('This invoice changed or was already saved. Reopen it.');
  if(recoverySnapshot?.exists()||onlineSnapshot?.exists())throw Error('This recovery was already saved.');
  if(current&&!canCorrect(current,role,uid))throw Error('This invoice cannot be edited.');
  input={...input,items:input.items?.map(makeTradeLine)};
  const amount=saleTotal(input.items??[],input.discountPaisa??0),next:Entry=current?{...correctedEntry(current,{...(input.discountPaisa!==undefined||current.discountPaisa!==undefined?{discountPaisa:input.discountPaisa??0}:{}),amount,date:input.date,note:current.note,...(input.paymentAccount?{paymentAccount:input.paymentAccount}:{})},new Date().toISOString()),items:input.items}:({...input,amount,createdBy:uid,createdRole:role,...(input.numberRangeId?{createdName:recorderName(profile.data() as {role:unknown;name:string})}:{}),status:hasAdminPermissions(role)?'approved':'pending'});
  const receipt=recovery?{...recovery,createdBy:uid,createdRole:role,...(next.createdName?{createdName:next.createdName}:{}),status:next.status}:undefined;
  const online=onlineRecovery?{...onlineRecovery,createdBy:uid,createdRole:role,...(next.createdName?{createdName:next.createdName}:{}),status:next.status}:undefined;
  if(receipt)validateVisit(next,receipt,online);
  if(current)next.updatedBy=uid;
  if(current)next.revisions=next.revisions!.map((revision,index)=>index===next.revisions!.length-1?{...revision,...(current.items?{items:current.items}:{})}:revision);
  if(next.status==='approved'){
   if(!hasAdminPermissions(role))throw Error('Only admins can post stock.');await checkBalance(tx,db,context);
   await allocateSale(tx,db,uid,next,current,operationId);
   next.balanceBefore=context.before;next.balanceAfter=context.before-balanceEffect(current??{...next,status:'cancelled'})+balanceEffect(next);next.tradeOperationId=operationId;
  }
  if(!current)appendNumberClaim(tx,db,next,uid);
  if(receipt){receipt.balanceBefore=context.before;receipt.balanceAfter=context.before-receipt.amount;if(online){online.balanceBefore=receipt.balanceAfter;online.balanceAfter=online.balanceBefore-online.amount;appendNumberClaim(tx,db,online,uid);tx.set(doc(db,'entries',online.id),encodeEntry(online));}next.balanceBefore=online?.balanceAfter??receipt.balanceAfter;next.balanceAfter=next.balanceBefore+balanceEffect(next);appendNumberClaim(tx,db,receipt,uid);appendVisitAccounts(tx,db,next,receipt,uid,online);tx.set(doc(db,'entries',receipt.id),encodeEntry(receipt));}
  else appendReceiptAccounts(tx,db,current,next,uid);const data=encodeEntry(next);tx.set(ref,data);tx.update(doc(db,'retailers',next.retailerId),{ledgerUpdatedAt:serverTimestamp()});
 });
}
export async function allocateSale(tx:Transaction,db:Firestore,uid:string,next:Entry,before:Entry|null,operationId:string){
 if(next.date<'2026-11-28'||next.date>today())throw Error('Check the inventory invoice date before approving.');
 if(saleTotal(next.items??[],next.discountPaisa??0)!==next.amount)throw Error('Invoice line totals do not match the bill.');
 if(before?.returnLockId)throw Error('This invoice has return history. Record a separate correction instead of editing its stock.');
 const oldCost=before?.status==='approved'?(await tx.get(doc(db,'saleCosts',next.id))).data():null;
 if(before?.status==='approved'&&before.items?.length&&!oldCost)throw Error('Original FIFO cost record is missing; no stock changes were made.');
 const allocations=(oldCost?.allocations??[]) as FifoAllocation[],ids=[...new Set([...(next.items??[]).map(line=>line.productId),...allocations.map(a=>a.productId)])];
 if(ids.length>8)throw Error('A correction can affect at most eight distinct stock products.');
 const products=new Map<string,InventoryProduct>(),books=new Map<string,FifoBook>();
 const snapshots=await Promise.all(ids.map(id=>tx.get(doc(db,'inventoryProducts',id))));
 for(const [index,id] of ids.entries()){const snapshot=snapshots[index];if(!snapshot.exists())throw Error('A selected product is unavailable.');const product={...snapshot.data(),id} as InventoryProduct;products.set(id,product);books.set(id,restoreFifo(productBook(product),allocations.filter(a=>a.productId===id)));}
 const result:FifoAllocation[]=[];let cost=0;
 for(const line of next.items??[]){const product=products.get(line.productId)!;if(product.piecesPerCarton!==line.piecesPerCarton||product.name!==line.name)throw Error('Product packaging or name changed. Reopen the invoice and check its items.');const consumed=consumeFifo(books.get(line.productId)!,line.quantityPieces,line.productId);books.set(line.productId,consumed.book);result.push(...consumed.allocations);cost+=consumed.costPaisa;if(!Number.isSafeInteger(cost))throw Error('Invoice FIFO cost exceeds the supported money range.');}
 const officeDeltas=new Map<string,number>();
 for(const line of before?.status==='approved'?before.items??[]:[])if(line.stockLocation==='office')officeDeltas.set(line.productId,(officeDeltas.get(line.productId)??0)+line.quantityPieces);
 for(const line of next.items??[])if(line.stockLocation==='office')officeDeltas.set(line.productId,(officeDeltas.get(line.productId)??0)-line.quantityPieces);
 stockOperation(tx,db,uid,operationId,before?.status==='approved'?'sale-correction':'sale',products,books,{date:next.date,entryId:next.id,revenuePaisa:next.amount,costPaisa:cost,allocations:result},officeDeltas);
 tx.set(doc(db,'saleCosts',next.id),{date:next.date,type:next.type,retailerId:next.retailerId,number:next.number??'',createdAt:oldCost?.createdAt??serverTimestamp(),entryId:next.id,revenuePaisa:next.amount,costPaisa:cost,grossProfitPaisa:next.amount-cost,allocations:result,operationId,updatedBy:uid,updatedAt:serverTimestamp(),revisions:[...(oldCost?.revisions??[]),...(oldCost?[{operationId:oldCost.operationId,revenuePaisa:oldCost.revenuePaisa,costPaisa:oldCost.costPaisa,allocations:oldCost.allocations}]:[])]});
}
