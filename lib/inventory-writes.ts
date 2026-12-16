import {postTransaction} from './post-transaction';
import {validateOfficePieces} from './stock-locations';
import {doc,runTransaction,serverTimestamp,type Firestore} from './firestore';
import {inventoryFields,inventoryView,validateInventory,type InventoryFields,type InventoryProduct} from './inventory';
import {correctedStock,averageCost,productBook} from './trade-stock';
export async function saveInventoryProduct(database:Firestore,uid:string,id:string,expectedVersion:number,input:InventoryFields){
 const productRef=doc(database,'inventoryProducts',id),movementRef=doc(database,'inventoryMovements',`${id}-${String(expectedVersion+1).padStart(10,'0')}`);
 return runTransaction(database,async tx=>{
  const snapshot=await tx.get(productRef),before=snapshot.exists()?snapshot.data():null;
  if((before?.version??0)!==expectedVersion)throw Error('This product changed on another device. Reopen it before saving.');
  const current=before as Omit<InventoryProduct,'id'>|null;
  let fields=validateInventory({...input,...(current?.officePieces!==undefined&&input.officePieces===undefined?{officePieces:current.officePieces}:{})},current?.source??null);
  // Any stock, price or product change invalidates a previous physical check.
  if(current){const previous=inventoryFields(current);const {inventoryVerified:_old,...a}=previous,{inventoryVerified:_new,...b}=fields;if(JSON.stringify(a)!==JSON.stringify(b))fields={...fields,inventoryVerified:false};}
  const brand=await tx.get(doc(database,'inventoryBrands',fields.brandId));if(!brand.exists())throw Error('Select an existing brand.');
  if(fields.categoryId){const category=await tx.get(doc(database,'inventoryCategories',fields.categoryId));if(!category.exists())throw Error('Select an existing category.');}
  const fifo=current?.fifo?correctedStock({...current,id},fields.quantityPieces,fields.costPaisa,movementRef.id,new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Karachi'}).format(new Date())):undefined;
  const next={...fields,...(fifo?{fifo,costPaisa:averageCost(fifo),costBasis:'piece' as const}:{}),...(current?.operationTradeId?{operationTradeId:current.operationTradeId}:{}),source:current?.source??null,version:expectedVersion+1,lastMovementId:movementRef.id,createdAt:current?.createdAt??serverTimestamp(),createdBy:current?.createdBy??uid,updatedAt:serverTimestamp(),updatedBy:uid};
  tx.set(productRef,next);
  const {id:_id,...view}=inventoryView({id,...next});
  tx.set(doc(database,'inventoryViews',id),view);
  tx.set(movementRef,{productId:id,before:before??{},after:next,createdBy:uid,createdAt:serverTimestamp()});
  return {id,...next} as InventoryProduct;
 });
}
export async function saveInventoryCatalog(database:Firestore,uid:string,type:'brands'|'categories',id:string,name:string,categoryId=''){
 const cleaned=name.trim().replace(/\s+/g,' ');if(!cleaned||cleaned.length>100)throw Error('Enter a name with 1–100 characters.');
 const ref=doc(database,type==='brands'?'inventoryBrands':'inventoryCategories',id);
 await runTransaction(database,async tx=>{await tx.get(ref);if(categoryId){const category=await tx.get(doc(database,'inventoryCategories',categoryId));if(!category.exists())throw Error('Select an existing category.');}tx.set(ref,{name:cleaned,...(type==='brands'?{categoryId}:{}),updatedBy:uid,updatedAt:serverTimestamp()});});
}

export async function setInventoryFrequentlyUsed(database:Firestore,uid:string,id:string,expectedVersion:number,frequentlyUsed:boolean){
 if(typeof frequentlyUsed!=='boolean')throw Error('Choose a valid frequently used status.');
 const ref=doc(database,'inventoryProducts',id),movement=doc(database,'inventoryMovements',`${id}-${String(expectedVersion+1).padStart(10,'0')}`);
 return runTransaction(database,async tx=>{const snapshot=await tx.get(ref);if(!snapshot.exists())throw Error('This product no longer exists.');const before=snapshot.data();if(before.version!==expectedVersion)throw Error('This product changed. Reopen it before changing frequently used.');
  const next={...before,frequentlyUsed,version:expectedVersion+1,lastMovementId:movement.id,updatedAt:serverTimestamp(),updatedBy:uid};
  tx.set(ref,next);const {id:_,...view}=inventoryView({id,...next} as InventoryProduct);tx.set(doc(database,'inventoryViews',id),view);tx.set(movement,{productId:id,before,after:next,createdBy:uid,createdAt:serverTimestamp()});
  return {id,...next} as InventoryProduct;
 });
}

// Verification is metadata only: never normalize names/notes or rebuild FIFO.
export async function setInventoryVerified(database:Firestore,uid:string,id:string,expectedVersion:number,verified:boolean){
 if(typeof verified!=='boolean')throw Error('Choose a valid inventory verification status.');
 const ref=doc(database,'inventoryProducts',id),movement=doc(database,'inventoryMovements',`${id}-${String(expectedVersion+1).padStart(10,'0')}`);
 return runTransaction(database,async tx=>{
  const snapshot=await tx.get(ref);if(!snapshot.exists())throw Error('This product no longer exists.');const before=snapshot.data();
  if(before.version!==expectedVersion)throw Error('This product changed on another device. Reopen it before verifying.');
  validateInventory({...inventoryFields(before as InventoryProduct),inventoryVerified:verified},before.source??null);
  if(verified&&before.fifo)productBook({id,...before} as InventoryProduct);
  const next={...before,inventoryVerified:verified,version:expectedVersion+1,lastMovementId:movement.id,updatedAt:serverTimestamp(),updatedBy:uid};
  tx.set(ref,next);const {id:_,...view}=inventoryView({id,...next} as InventoryProduct);tx.set(doc(database,'inventoryViews',id),view);
  tx.set(movement,{productId:id,before,after:next,createdBy:uid,createdAt:serverTimestamp()});
  return {id,...next} as InventoryProduct;
 });
}

// Location moves retain the product's FIFO layers and total pieces.
export async function setOfficeStock(database:Firestore,uid:string,id:string,expectedVersion:number,officePieces:number,outer?:import('./firestore').Transaction){
 const ref=doc(database,'inventoryProducts',id),movement=doc(database,'inventoryMovements',id+'-'+String(expectedVersion+1).padStart(10,'0'));
 return postTransaction(outer,database,async tx=>{
  const snapshot=await tx.get(ref);
  if(!snapshot.exists())throw Error('This product no longer exists.');
  const before=snapshot.data() as Omit<InventoryProduct,'id'>;
  if(before.version!==expectedVersion)throw Error('Stock changed. Reopen the product and try again.');
  validateOfficePieces(before.quantityPieces,officePieces);
  const next={...before,officePieces,version:before.version+1,lastMovementId:movement.id,updatedAt:serverTimestamp(),updatedBy:uid};
  tx.set(ref,next);const {id:_,...view}=inventoryView({id,...next});
  tx.set(doc(database,'inventoryViews',id),view);
  tx.set(movement,{productId:id,before,after:next,createdBy:uid,createdAt:serverTimestamp()});
  return {id,...next} as InventoryProduct;
 });
}
