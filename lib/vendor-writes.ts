import {postTransaction} from './post-transaction';
import {adjustmentBalance,type VendorAdjustment} from './vendor-adjustment';
import {vendorPurchaseEffect,type VendorPurchasePayment} from './vendor-purchase';
import {validateVendorOpening,vendorOpeningEntryId,type VendorOpening} from './vendor-opening';
import {hasAdminPermissions} from './account-access';
import {collection,doc,runTransaction,serverTimestamp,increment,type Firestore} from './firestore';
import {contactFields,type RetailerContact} from './retailer-contacts';
import {appendFifo,documentNumber,tradeTotal,type TradeLine} from './stock-trade';
import {productBook} from './trade-stock';
import {stockOperation} from './trade-writes';
import type {InventoryProduct} from './inventory';
import {cashAccountId,type CashAccountId} from './cash-accounts';
export type Vendor={contactReview?:import('./contact-review').ContactReview|null;id:string;name:string;phone:string;contacts:RetailerContact[];balancePaisa:number;version:number;deleted?:boolean;lastEntryId?:string;openingBalancePaisa?:number;openingDate?:string;openingEntryId?:string};
export async function saveVendor(db:Firestore,uid:string,id:string,input:{name:string;contacts:RetailerContact[];deleted?:boolean;opening?:VendorOpening},expectedVersion:number){
 const name=input.name.trim();if(!name||name.length>200)throw Error('Enter a vendor name (up to 200 characters).');const contacts=contactFields(input.contacts);if(input.opening)validateVendorOpening(input.opening);
 await runTransaction(db,async tx=>{const profile=await tx.get(doc(db,'users',uid));if(!hasAdminPermissions(profile.data()?.role)||!profile.data()?.active)throw Error('Only admins can manage vendors.');const ref=doc(db,'vendors',id),snapshot=await tx.get(ref),current=snapshot.data();if((current?.version??0)!==expectedVersion)throw Error('Vendor changed; reopen it.');if(input.deleted&&current?.balancePaisa)throw Error('Settle the vendor balance before archiving.');if(input.opening&&current)throw Error('Use Set opening balance for an existing vendor.');const opening=input.opening,entryId=opening?vendorOpeningEntryId(id):'';tx.set(ref,{...current,name,...contacts,balancePaisa:opening?.amountPaisa??current?.balancePaisa??0,version:expectedVersion+1,deleted:input.deleted??current?.deleted??false,lastEntryId:entryId||current?.lastEntryId||'',...(opening?{openingBalancePaisa:opening.amountPaisa,openingDate:opening.date,openingEntryId:entryId}:{}),updatedBy:uid,updatedAt:serverTimestamp()});if(opening)tx.set(doc(db,'vendorEntries',entryId),openingEntry(id,opening,opening.amountPaisa,uid));});
}
function openingEntry(vendorId:string,opening:VendorOpening,balanceAfter:number,uid:string){return {vendorId,kind:'opening',number:'OPENING',amount:opening.amountPaisa,items:[],date:opening.date,note:'Opening balance',payment:'opening',account:'',balanceAfter,createdBy:uid,createdAt:serverTimestamp()};}
export async function setVendorOpeningBalance(db:Firestore,uid:string,expected:Vendor,opening:VendorOpening){
 validateVendorOpening(opening);const entryId=vendorOpeningEntryId(expected.id);
 await runTransaction(db,async tx=>{const profile=await tx.get(doc(db,'users',uid));if(!profile.data()?.active||!hasAdminPermissions(profile.data()?.role))throw Error('Only admin and accountant can set vendor opening balances.');const ref=doc(db,'vendors',expected.id),snapshot=await tx.get(ref),entry=await tx.get(doc(db,'vendorEntries',entryId));if(!snapshot.exists())throw Error('Vendor unavailable.');const current=snapshot.data()!;if(current.openingEntryId){if(current.openingEntryId===entryId&&current.openingBalancePaisa===opening.amountPaisa&&current.openingDate===opening.date&&entry.exists())return;throw Error('The opening balance is already recorded and cannot be replaced.');}if(current.version!==expected.version||current.deleted||entry.exists())throw Error('Vendor changed. Reopen it before setting the opening balance.');const balanceAfter=current.balancePaisa+opening.amountPaisa;if(!Number.isSafeInteger(balanceAfter))throw Error('Vendor balance exceeds the money range.');tx.set(doc(db,'vendorEntries',entryId),openingEntry(expected.id,opening,balanceAfter,uid));tx.update(ref,{openingBalancePaisa:opening.amountPaisa,openingDate:opening.date,openingEntryId:entryId,balancePaisa:balanceAfter,lastEntryId:entryId,version:current.version+1,updatedBy:uid,updatedAt:serverTimestamp()});});
}
export async function vendorTransaction(db:Firestore,uid:string,input:{id:string;vendorId:string;date:string;kind:'purchase'|'payment';items:TradeLine[];payment:VendorPurchasePayment;account:CashAccountId;amount:number;note:string},outer?:import('./firestore').Transaction){
 const amount=input.kind==='purchase'?tradeTotal(input.items):input.amount;if(!Number.isSafeInteger(amount)||amount<1||amount>10000000000)throw Error('Enter a positive payment amount.');
 if(input.kind==='payment'&&input.payment!=='cash')throw Error('Vendor payments require a paying account.');
 if(input.note.length>1000)throw Error('Use a reference with up to 1,000 characters.');
 const paying=input.kind==='payment'||input.payment==='cash';if(paying&&!cashAccountId(input.account))throw Error('Select a paying account.');
 return postTransaction(outer,db,async tx=>{
  const profile=await tx.get(doc(db,'users',uid));if(!hasAdminPermissions(profile.data()?.role)||!profile.data()?.active)throw Error('Only admins can record purchases and vendor payments.');
  const vendorRef=doc(db,'vendors',input.vendorId),entryRef=doc(db,'vendorEntries',input.id),vendor=await tx.get(vendorRef),existing=await tx.get(entryRef);if(existing.exists())throw Error('This transaction is already recorded.');if(!vendor.exists()||vendor.data().deleted)throw Error('Select an active vendor.');
  const cash=paying?await tx.get(doc(db,'cashAccounts',input.account)):null;if(paying&&(cash?.data()?.balance??0)<amount)throw Error('The paying account has insufficient confirmed funds.');
  const products=new Map<string,InventoryProduct>(),books=new Map();
  if(input.kind==='purchase')for(const line of input.items){const snapshot=await tx.get(doc(db,'inventoryProducts',line.productId));if(!snapshot.exists())throw Error('Product no longer exists.');const product={...snapshot.data(),id:snapshot.id} as InventoryProduct;if(product.piecesPerCarton!==line.piecesPerCarton)throw Error('Carton size changed; reopen this purchase.');products.set(product.id,product);books.set(product.id,appendFifo(productBook(product),{id:input.id,date:input.date,pieces:line.quantityPieces,costPaisa:line.amount,order:new Date().toISOString()}));}
  if(vendor.data().openingDate&&input.date<vendor.data().openingDate)throw Error('The transaction date cannot be before this vendor’s opening date.');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(input.date)||input.date<'2026-11-28'||input.date>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Karachi'}).format(new Date()))throw Error('Choose a valid purchase/payment date.');
  const purchase=input.kind==='purchase'?vendorPurchaseEffect(vendor.data().balancePaisa,amount,input.payment):null,balancePaisa=purchase?.balanceAfter??vendor.data().balancePaisa-amount;if(!Number.isSafeInteger(balancePaisa))throw Error('Vendor balance exceeds the money range.');
  if(input.kind==='purchase')stockOperation(tx,db,uid,input.id,'purchase',products,books,{vendorId:input.vendorId,vendorEntryId:input.id,costPaisa:amount},new Map(input.items.filter(line=>line.stockLocation==='office').map(line=>[line.productId,line.quantityPieces])));
  const receipt={vendorId:input.vendorId,kind:input.kind,number:documentNumber(input.kind==='purchase'?'purchase':'vendor-payment',input.id,input.date),amount,items:input.items,date:input.date,note:input.note.trim(),payment:paying?'cash':input.payment,account:paying?input.account:'',...(input.payment==='advance'?{advanceAppliedPaisa:purchase!.advanceAppliedPaisa}:{}),balanceAfter:balancePaisa,createdBy:uid,createdAt:serverTimestamp()};
  tx.set(entryRef,receipt);
  tx.update(vendorRef,{balancePaisa,version:vendor.data().version+1,lastEntryId:input.id,updatedBy:uid,updatedAt:serverTimestamp()});
  if(paying){tx.set(doc(db,'cashAccounts',input.account),{balance:increment(-amount),pending:increment(0),operationKind:'vendor',operationId:input.id,updatedBy:uid,updatedAt:serverTimestamp()},{merge:true});tx.set(doc(db,'cashMovements',input.id),{kind:'vendor-payment',from:input.account,amount,date:input.date,note:vendor.data().name+(input.note?' · '+input.note:''),createdBy:uid,createdAt:serverTimestamp()});}
  return receipt;
 });
}

export async function adjustVendorBalance(db:Firestore,uid:string,expected:Vendor,input:VendorAdjustment,outer?:import('./firestore').Transaction){
 const balanceAfter=adjustmentBalance(expected.balancePaisa,input,expected.openingDate),note=input.reason.trim();
 const vendorRef=doc(db,'vendors',expected.id),entryRef=doc(db,'vendorEntries',input.id);
 await postTransaction(outer,db,async tx=>{
  const [profile,snapshot,receipt]=await Promise.all([tx.get(doc(db,'users',uid)),tx.get(vendorRef),tx.get(entryRef)]);
  const actor=profile.data(),current=snapshot.data();
  if(!actor?.active||!hasAdminPermissions(actor.role))throw Error('Only the admin or accountant can adjust vendor balances.');
  if(receipt.exists()){
   const previous=receipt.data();
   if(previous.kind==='adjustment'&&!!previous.pnl===!!input.pnl&&previous.vendorId===expected.id&&previous.amount===input.amount&&previous.date===input.date&&previous.note===note&&previous.createdBy===uid)return;
   throw Error('This adjustment reference is already in use.');
  }
  if(!current||current.deleted)throw Error('Choose an active vendor.');
  if(current.version!==expected.version||current.balancePaisa!==expected.balancePaisa)throw Error('The vendor balance changed. Reopen the adjustment to review the new balance.');
  const stamp=serverTimestamp();
  tx.set(entryRef,{vendorId:expected.id,kind:'adjustment',...(input.pnl!==undefined?{pnl:input.pnl}:{}),amount:input.amount,date:input.date,note,balanceBefore:current.balancePaisa,balanceAfter,createdBy:uid,createdName:actor.name,createdAt:stamp});
  tx.update(vendorRef,{balancePaisa:balanceAfter,version:current.version+1,lastEntryId:input.id,updatedBy:uid,updatedAt:stamp});
 });
}
