import {collection,doc,writeBatch,runTransaction,serverTimestamp,increment,type Firestore} from './firestore';
import {hasAdminPermissions} from './account-access';
import {validateInventory,inventoryView,type InventoryProduct} from './inventory';
import {productBook} from './trade-stock';
import {appendFifo,restoreFifo,fifoBook,type FifoAllocation} from './stock-trade';
import {decodeEntry} from './entry-document';
import {sameEntryVersion} from './entry-edit';
import {checkBalance,stockOperation,type BalanceContext} from './trade-writes';
import {today,type Entry} from './ledger';
import {validateReturn,originalReturnCredit,returnAllocation,returnEffect,type ReturnDetails,type ReturnUsage} from './sale-return';
export function submitReturn(db:Firestore,uid:string,entry:Entry,details:ReturnDetails){
 validateReturn(entry.returnInfo!,entry.amount);
 if(entry.type!=='sale-return'||entry.status!=='pending'||entry.createdBy!==uid||entry.date>today()||entry.date<'2026-11-28'||!entry.note.trim()||entry.note.length>1000)throw Error('Check the return date and reason.');
 if(!entry.returnInfo!.sourceSaleId&&(!Number.isSafeInteger(details.stockCostPaisa)||details.stockCostPaisa!<1||details.stockCostPaisa!>10000000000))throw Error('Enter the total stock cost separately from the credit amount.');
 if(details.newProduct)validateInventory(details.newProduct);
 const batch=writeBatch(db);batch.set(doc(db,'entries',entry.id),entry);batch.set(doc(db,'saleReturnDetails',entry.id),{...details,createdBy:uid});batch.update(doc(db,'retailers',entry.retailerId),{ledgerUpdatedAt:serverTimestamp()});return batch.commit();
}
export async function reviewReturn(db:Firestore,uid:string,expected:Entry,decision:'approved'|'cancelled',context?:BalanceContext){
 await runTransaction(db,async tx=>{
  const ref=doc(db,'entries',expected.id),[profile,snapshot,account]=await Promise.all([tx.get(doc(db,'users',uid)),tx.get(ref),tx.get(doc(db,'retailers',expected.retailerId))]);
  if(!profile.data()?.active||!hasAdminPermissions(profile.data()?.role))throw Error('Only admin and accountant can verify returns.');
  if(!snapshot.exists()||!account.exists())throw Error('Return or account unavailable.');
  const entry=decodeEntry(snapshot.data(),snapshot.id);if(entry.type!=='sale-return'||entry.status!=='pending'||!sameEntryVersion(entry,expected))throw Error('This return changed or was reviewed. Refresh it.');
  const info=validateReturn(entry.returnInfo!,entry.amount);
  if(decision==='cancelled'){tx.update(ref,{status:decision,reviewedBy:uid,reviewedAt:serverTimestamp()});tx.update(doc(db,'retailers',entry.retailerId),{ledgerUpdatedAt:serverTimestamp()});return;}
  if(!context)throw Error('Refresh the account balance before approval.');await checkBalance(tx,db,context);
  if(account.data()?.deletedAt)throw Error('Restore the account before approving this return.');
  const detailSnap=await tx.get(doc(db,'saleReturnDetails',entry.id));if(!detailSnap.exists())throw Error('Return cost details are missing.');const details=detailSnap.data() as ReturnDetails;
  const productSnap=await tx.get(doc(db,'inventoryProducts',info.productId));let product=productSnap.exists()?{...productSnap.data(),id:productSnap.id} as InventoryProduct:null;
  const brand=await tx.get(doc(db,'inventoryBrands',info.brandId));if(!brand.exists())throw Error('Return brand is unavailable.');
  let allocations:FifoAllocation[]=[],cost=details.stockCostPaisa??0,usage:ReturnUsage|null=null,source:Entry|null=null,lock:Record<string,ReturnUsage>={};
  if(info.sourceSaleId){
   const [sale,costs,lockSnap]=await Promise.all([tx.get(doc(db,'entries',info.sourceSaleId)),tx.get(doc(db,'saleCosts',info.sourceSaleId)),tx.get(doc(db,'saleReturnLocks',info.sourceSaleId))]);
   if(!sale.exists()||!costs.exists())throw Error('Original invoice FIFO cost is unavailable. Use a return without a recorded sale and enter its cost.');source=decodeEntry(sale.data(),sale.id);
   if(source.retailerId!==entry.retailerId||entry.date<source.date)throw Error('The original sale account or date does not match this return.');
   lock=lockSnap.data()?.products??{};const prior=lock[info.productId]??{pieces:0,creditPaisa:0,allocations:[]};
   const credit=originalReturnCredit(source,info.productId,info.quantityPieces,prior);if(credit!==entry.amount)throw Error('The original sale or its previous returns changed. Cancel this request and enter it again.');
   const result=returnAllocation(costs.data()!.allocations,prior.allocations,info.productId,info.quantityPieces);allocations=result.allocations;cost=result.costPaisa;usage={pieces:prior.pieces+info.quantityPieces,creditPaisa:prior.creditPaisa+entry.amount,allocations:[...prior.allocations,...allocations]};
  }else if(!Number.isSafeInteger(cost)||cost<1||cost>10000000000)throw Error('Enter the total stock cost for this return.');
  if(product&&(product.brandId!==info.brandId||product.name!==info.productName))throw Error('The catalogue product changed. Re-enter the return with the current product.');
  const newFields=details.newProduct?validateInventory(details.newProduct):null;
  if(!product&&newFields){const view=info.newProduct;if(!view||view.kind!==newFields.kind||view.categoryId!==newFields.categoryId||view.volumeMl!==newFields.volumeMl||view.piecesPerCarton!==newFields.piecesPerCarton)throw Error('The new product preview and proposed packaging differ. Cancel and re-enter this return.');}
  if(!product){if(!newFields||info.sourceSaleId||newFields.name!==info.productName||newFields.brandId!==info.brandId||newFields.quantityPieces!==0||newFields.costBasis!=='piece'||!newFields.piecesPerCarton||(newFields.kind==='fluid'&&!newFields.volumeMl))throw Error('Complete the new product details before approving.');if(newFields.categoryId){const category=await tx.get(doc(db,'inventoryCategories',newFields.categoryId));if(!category.exists())throw Error('Category unavailable.');}}
  let refundBalance=0;if(info.settlement==='refund'){const cash=await tx.get(doc(db,'cashAccounts',info.refundAccount));refundBalance=cash.data()?.balance??0;if(refundBalance<entry.amount)throw Error('The selected refund account has insufficient confirmed money.');}
  // All reads precede writes. Each approval is an atomic stock/account/audit commit.
  if(usage){tx.set(doc(db,'saleReturnLocks',info.sourceSaleId),{products:{...lock,[info.productId]:usage},lastReturnId:entry.id});tx.update(doc(db,'entries',info.sourceSaleId),{returnLockId:entry.id});}
  const restored=info.condition==='resellable';
  if(product&&restored){let book=productBook(product);book=source?restoreFifo(book,allocations):appendFifo(book,{id:'return-'+entry.id,date:entry.date,order:entry.createdAt,pieces:info.quantityPieces,costPaisa:cost});stockOperation(tx,db,uid,entry.id,'sale-return',new Map([[product.id,product]]),new Map([[product.id,book]]),{entryId:entry.id,date:entry.date,costPaisa:cost},info.stockLocation==='office'?new Map([[product.id,info.quantityPieces]]):new Map());}
  if(!product){const fields=newFields!,book=fifoBook(restored?[{id:'return-'+entry.id,date:entry.date,pieces:info.quantityPieces,costPaisa:cost}]:[]),movementId=info.productId+'-0000000001';const next={...fields,...(info.stockLocation==='office'?{officePieces:restored?info.quantityPieces:0}:{}),quantityPieces:restored?info.quantityPieces:0,fifo:book,costPaisa:Math.round(cost/info.quantityPieces),source:null,version:1,lastMovementId:movementId,createdBy:uid,createdAt:serverTimestamp(),updatedBy:uid,updatedAt:serverTimestamp(),inventoryVerified:false};tx.set(doc(db,'inventoryProducts',info.productId),next);const {id:_,...view}=inventoryView({id:info.productId,...next});tx.set(doc(db,'inventoryViews',info.productId),view);tx.set(doc(db,'inventoryMovements',movementId),{productId:info.productId,before:{},after:next,createdBy:uid,createdAt:serverTimestamp()});}
  if(info.settlement==='refund'){tx.set(doc(db,'cashAccounts',info.refundAccount),{balance:increment(-entry.amount),pending:increment(0),operationKind:'sale-return',operationId:entry.id,updatedBy:uid,updatedAt:serverTimestamp()},{merge:true});tx.set(doc(db,'cashMovements','return-'+entry.id),{kind:'sale-return',account:info.refundAccount,amount:entry.amount,direction:'out',date:entry.date,note:'Sale return '+entry.number,returnId:entry.id,createdBy:uid,createdAt:serverTimestamp()});}
  tx.set(doc(db,'saleReturnCosts',entry.id),{entryId:entry.id,sourceSaleId:info.sourceSaleId,costPaisa:cost,stockRestored:restored,allocations,revenueReversalPaisa:entry.amount,cogsReversalPaisa:restored?cost:0,createdBy:uid,createdAt:serverTimestamp()});
  tx.update(ref,{status:decision,reviewedBy:uid,reviewedAt:serverTimestamp(),balanceBefore:context.before,balanceAfter:context.before+returnEffect(entry)});tx.update(doc(db,'retailers',entry.retailerId),{ledgerUpdatedAt:serverTimestamp()});
 });
}
