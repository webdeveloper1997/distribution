import {validateOfficePieces} from './stock-locations';
import {parsePrice} from './price-input';
export type InventoryBrand={id:string;name:string;categoryId:string};
export type InventoryCategory={id:string;name:string};
export type InventorySource={batchId:string;row:number;group:string;description:string;quantity:number;averageCostPaisa:number;assetValuePaisa:number;quantityFormula:string;issues:string[]};
export type InventoryFields={officePieces?:number;frequentlyUsed?:boolean;name:string;brandId:string;categoryId:string;kind:'fluid'|'filter'|'other';volumeMl:number|null;piecesPerCarton:number|null;quantityPieces:number;costPaisa:number;costBasis:'piece'|'carton'|'unconfirmed';inventoryVerified:boolean;reviewNote:string};
export type InventoryProduct=InventoryFields&{fifo?:import('./stock-trade').FifoBook;operationTradeId?:string;id:string;version:number;source:InventorySource|null;lastMovementId:string;updatedAt?:unknown;updatedBy:string;createdAt?:unknown;createdBy:string};
export type InventoryView=Pick<InventoryProduct,'officePieces'|'frequentlyUsed'|'id'|'name'|'brandId'|'categoryId'|'kind'|'volumeMl'|'piecesPerCarton'|'quantityPieces'|'inventoryVerified'|'version'>;
// Allowlist, never a spread: source references, review notes and audit snapshots
// can contain prices too. Firestore cannot grant access to individual fields.
export function inventoryView(product:InventoryView):InventoryView{
 const {id,name,brandId,categoryId,kind,volumeMl,piecesPerCarton,quantityPieces,inventoryVerified,version}=product;
 return {id,name,brandId,categoryId,kind,volumeMl,piecesPerCarton,quantityPieces,inventoryVerified,version,...(product.officePieces!==undefined?{officePieces:product.officePieces}:{}),...(product.frequentlyUsed!==undefined?{frequentlyUsed:product.frequentlyUsed}:{})};
}
export function inventoryCategory(product:Pick<InventoryFields,'categoryId'|'brandId'>,brands:InventoryBrand[]){return product.categoryId||brands.find(brand=>brand.id===product.brandId)?.categoryId||'';}
export function inventoryValue(product:InventoryFields){
 if('fifo' in product&&product.fifo)return (product.fifo as import('./stock-trade').FifoBook).totalCostPaisa;
 if(product.costBasis==='unconfirmed'||(product.costBasis==='carton'&&!product.piecesPerCarton))return null;
 const numerator=BigInt(product.quantityPieces)*BigInt(product.costPaisa),divisor=BigInt(product.costBasis==='carton'?product.piecesPerCarton!:1),absolute=numerator<0n?-numerator:numerator;
 const result=Number((absolute+divisor/2n)/divisor)*(numerator<0n?-1:1);
 if(!Number.isSafeInteger(result))throw Error('Stock value exceeds the supported money range.');
 return result;
}
export function inventoryProblems(product:InventoryFields,source:InventorySource|null){
 const issues:string[]=[];
 if(product.costBasis==='unconfirmed')issues.push('Confirm whether the cost and stock quantity are per piece or carton.');
 if(!product.piecesPerCarton)issues.push('Enter pieces per carton.');
 if(product.kind==='fluid'&&!product.volumeMl)issues.push('Enter litres per bottle.');
 if(product.quantityPieces<0)issues.push('Check the negative stock quantity.');
 if(source?.issues.length&&!product.reviewNote.trim())issues.push('Add a review note explaining the source discrepancies.');
 return issues;
}
export function validateInventory(input:InventoryFields,source:InventorySource|null=null):InventoryFields{
 const next={...input,name:input.name.trim().replace(/\s+/g,' '),reviewNote:input.reviewNote.trim()};
 if(!next.name||next.name.length>200)throw Error('Enter a product name with 1–200 characters.');
 if(!next.brandId||next.brandId.includes('/')||next.categoryId.includes('/'))throw Error('Select a brand and a valid category.');
 if(!['fluid','filter','other'].includes(next.kind)||!['piece','carton','unconfirmed'].includes(next.costBasis))throw Error('Select a product type and cost basis.');
 if(!Number.isSafeInteger(next.quantityPieces)||Math.abs(next.quantityPieces)>10000000)throw Error('Enter a whole number of pieces within 10,000,000.');
 if(!Number.isSafeInteger(next.costPaisa)||next.costPaisa<0||next.costPaisa>10000000000)throw Error('Enter a valid non-negative cost.');
 if(BigInt(Math.abs(next.quantityPieces))*BigInt(next.costPaisa)>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Stock value exceeds the supported money range.');
 if(next.volumeMl!==null&&(!Number.isSafeInteger(next.volumeMl)||next.volumeMl<1||next.volumeMl>1000000))throw Error('Enter a bottle size between 0.001 and 1,000 litres.');
 if(next.piecesPerCarton!==null&&(!Number.isSafeInteger(next.piecesPerCarton)||next.piecesPerCarton<1||next.piecesPerCarton>10000))throw Error('Enter whole pieces per carton between 1 and 10,000.');
 if(next.reviewNote.length>2000)throw Error('Keep the review note within 2,000 characters.');
 if(next.officePieces!==undefined)validateOfficePieces(next.quantityPieces,next.officePieces);
 if(next.frequentlyUsed!==undefined&&typeof next.frequentlyUsed!=='boolean')throw Error('Invalid frequently used status.');
 if(typeof next.inventoryVerified!=='boolean')throw Error('Invalid verification status.');
 if(next.inventoryVerified){const problems=inventoryProblems(next,source);if(problems.length)throw Error(problems.join(' '));}
 return next;
}
export function inventoryDecimal(value:string,multiplier:number){
 if(multiplier===100)return parsePrice(value,true);
 if(!/^\d+(\.\d+)?$/.test(value.trim()))throw Error('Enter a valid positive decimal number.');
 const result=Number(value)*multiplier;
 if(!Number.isSafeInteger(Math.round(result))||Math.abs(result-Math.round(result))>0.0001)throw Error(multiplier===100?'Costs can have at most two decimal places.':'Bottle sizes can have at most three decimal places.');
 return Math.round(result);
}
export function inventoryFields(product:InventoryFields):InventoryFields{
 const {name,brandId,categoryId,kind,volumeMl,piecesPerCarton,quantityPieces,costPaisa,costBasis,inventoryVerified,reviewNote}=product;
 return {name,brandId,categoryId,kind,volumeMl,piecesPerCarton,quantityPieces,costPaisa,costBasis,inventoryVerified,reviewNote,...(product.officePieces!==undefined?{officePieces:product.officePieces}:{}),...(product.frequentlyUsed!==undefined?{frequentlyUsed:product.frequentlyUsed}:{})};
}
