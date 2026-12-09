import {createHash} from 'node:crypto';
import {inventoryFields,inventoryValue,inventoryView,validateInventory,type InventoryBrand,type InventoryProduct} from './inventory';
export type OpeningRow={excelRow:number;brand:string;product:string;existingId:string|null;quantityInput:string|number|null;quantityKind:'keep-existing'|'bare-number-needs-unit'|'cartons-and-pieces';cartons:number;pieces:number;piecesPerCarton:number|null;costPaisa:number|null;inventoryVerified:boolean};
export type OpeningPlan={schemaVersion:number;status:string;sourceFile:string;sourceSha256:string;openingDate:string;counts:{sourceProducts:number};confirmed:{bareNumbersArePieces:boolean;amFilterCostPaisa:number;amFilterPiecesPerCarton:number;newCostsArePerPiece:boolean;brakeFluid500mlCostPaisa:number};rows:OpeningRow[];remove:{id:string}[]};
export function correctedOpening(plan:OpeningPlan,products:InventoryProduct[],brands:InventoryBrand[]){
 if(plan.schemaVersion!==1||plan.status!=='owner-confirmed'||!plan.confirmed?.bareNumbersArePieces||!plan.confirmed.newCostsArePerPiece||!/^\d{4}-\d{2}-\d{2}$/.test(plan.openingDate)||!/^[a-f0-9]{64}$/.test(plan.sourceSha256))throw Error('Opening import still needs valid owner confirmations.');
 if(plan.rows.length!==plan.counts.sourceProducts||new Set(plan.rows.map(r=>r.excelRow)).size!==plan.rows.length)throw Error('Duplicate or missing workbook rows.');
 const existingIds=plan.rows.flatMap(r=>r.existingId?[r.existingId]:[]),expected=[...existingIds,...plan.remove.map(p=>p.id)];
 if(new Set(expected).size!==expected.length||products.length!==expected.length||products.some(p=>!expected.includes(p.id)))throw Error('The product list changed since reconciliation. Reconcile the workbook again.');
 const byId=new Map(products.map(p=>[p.id,p])),byBrand=new Map(brands.map(b=>[b.name.trim().toLocaleLowerCase(),b])),newBrands:InventoryBrand[]=[],rows:InventoryProduct[]=[],references:{excelRow:number;productId:string;previousVersion:number}[]=[];
 const batchId='opening-correction-'+plan.openingDate+'-'+plan.sourceSha256.slice(0,12);
 for(const row of plan.rows){
  const before=row.existingId?byId.get(row.existingId):undefined;if(row.existingId&&!before)throw Error('A matched product is missing.');
  if(before?.fifo||before?.operationTradeId)throw Error('Stock has entered FIFO trading. Reconcile its operations before replacing opening stock.');
  if(before&&before.costBasis!=='piece')throw Error('Confirm the existing per-piece cost basis before correcting opening stock.');
  if(!Number.isSafeInteger(row.cartons)||!Number.isSafeInteger(row.pieces)||row.cartons<0||row.pieces<0)throw Error('Opening counts must be non-negative whole cartons and pieces.');
  let brand=byBrand.get(row.brand.trim().toLocaleLowerCase());if(!brand){brand={id:'brand-'+createHash('sha256').update(row.brand.trim().toLocaleLowerCase()).digest('hex').slice(0,16),name:row.brand.trim(),categoryId:''};if(brands.some(b=>b.id===brand!.id))throw Error('Brand identity collision.');byBrand.set(row.brand.trim().toLocaleLowerCase(),brand);newBrands.push(brand);}
  const isAM=!before&&row.brand.trim().toLowerCase()==='am'&&row.product.trim().toLowerCase()==='am filters';
  const piecesPerCarton=isAM?plan.confirmed.amFilterPiecesPerCarton:before?.piecesPerCarton??row.piecesPerCarton;
  const costPaisa=isAM?plan.confirmed.amFilterCostPaisa:!before&&/brake fluid.*500\s*ml/i.test(row.product)?plan.confirmed.brakeFluid500mlCostPaisa:before?.costPaisa??row.costPaisa;
  const quantityPieces=row.quantityKind==='keep-existing'?before?.quantityPieces:row.quantityKind==='bare-number-needs-unit'?row.pieces:row.cartons*(piecesPerCarton??0)+row.pieces;
  if(!piecesPerCarton||costPaisa===null||costPaisa===undefined||quantityPieces===undefined)throw Error('Missing quantity, carton size or per-piece cost.');
  if(!Number.isSafeInteger(costPaisa)||costPaisa<0||!Number.isSafeInteger(quantityPieces)||quantityPieces<0)throw Error('Invalid per-piece paisa cost or opening quantity.');
  let volumeMl=before?.volumeMl??null;const kind=before?.kind??(isAM?'filter':'fluid');
  if(!before&&!isAM){const ml=row.product.match(/(\d+(?:\.\d+)?)\s*ml\b/i),litres=[...row.product.matchAll(/(\d+(?:\.\d+)?)\s*(?:ltr|l)\b/ig)].at(-1);volumeMl=ml?Number(ml[1]):litres?Number(litres[1])*1000:null;}
  const id=before?.id??'opening-'+plan.openingDate.replaceAll('-','')+'-correction-'+plan.sourceSha256.slice(0,12)+'-r'+String(row.excelRow).padStart(3,'0');
  const hasInput=row.quantityInput!==null&&String(row.quantityInput).trim()!=='';
  const reviewNote=hasInput?String(row.quantityInput):before?.reviewNote??'';
  const fields={...(before?inventoryFields(before):{}),name:row.product.trim(),brandId:brand.id,categoryId:before?.categoryId??'',kind,volumeMl,piecesPerCarton,quantityPieces,costPaisa,costBasis:'piece' as const,inventoryVerified:row.inventoryVerified,reviewNote};
  const value=inventoryValue(fields);if(value===null)throw Error('Opening stock valuation is unavailable.');
  const source={batchId,row:row.excelRow,group:row.brand,description:row.product,quantity:quantityPieces,averageCostPaisa:costPaisa,assetValuePaisa:value,quantityFormula:hasInput?String(row.quantityInput):'',issues:[]};
  validateInventory(fields,source);
  const version=(before?.version??0)+1;rows.push({...fields,id,source,version,lastMovementId:id+'-'+String(version).padStart(10,'0'),createdAt:before?.createdAt,createdBy:before?.createdBy??'',updatedBy:''});references.push({excelRow:row.excelRow,productId:id,previousVersion:before?.version??0});
 }
 if(new Set(rows.map(p=>p.id)).size!==rows.length)throw Error('Duplicate output products.');
 return {batchId,products:rows,newBrands,references,removed:plan.remove.map(p=>byId.get(p.id)!),summary:{products:rows.length,newProducts:rows.filter(p=>!byId.has(p.id)).length,removed:plan.remove.length,verified:rows.filter(p=>p.inventoryVerified).length,notVerified:rows.filter(p=>!p.inventoryVerified).length,blankQuantitiesPreserved:plan.rows.filter(r=>r.quantityKind==='keep-existing').length,totalPieces:rows.reduce((n,p)=>n+p.quantityPieces,0),openingValuePaisa:rows.reduce((n,p)=>n+inventoryValue(p)!,0)}};
}
export {inventoryView};
