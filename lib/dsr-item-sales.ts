import type {Entry} from './ledger';
export function dsrItemName(item:{name:string;brandName?:string;volumeMl?:number|null}){
 let name=item.name;const brand=item.brandName?.trim();if(brand&&!name.toLowerCase().includes(brand.toLowerCase()))name=brand+' '+name;
 if(item.volumeMl){const litres=String(item.volumeMl/1000),size=new RegExp('(?:^|[^0-9.])(?:'+litres.replace('.', '\\.')+'\\s*(?:l(?:itre|iter)?s?|ltrs?)|'+item.volumeMl+'\\s*ml)(?:$|[^a-z])','i');if(!size.test(name))name+=' · '+litres+' L';}
 return name;
}
export type ItemSalesTotal={productId:string;name:string;soldPieces:number;returnedPieces:number;salesPaisa:number;discountPaisa:number;returnPaisa:number;netSalesPaisa:number};
export type ItemSalesSummary={items:ItemSalesTotal[];unitemizedSalesPaisa:number;unitemizedReturnPaisa:number};
// Discount allocation uses cumulative integer-paisa proportions: every invoice
// reconciles exactly, including rounding remainders across multiple products.
export function itemSalesSummary(entries:Entry[]):ItemSalesSummary{
 const items=new Map<string,ItemSalesTotal>(),seen=new Set<string>();let unitemizedSalesPaisa=0,unitemizedReturnPaisa=0;
 const get=(productId:string,name:string)=>{let row=items.get(productId);if(!row){row={productId,name,soldPieces:0,returnedPieces:0,salesPaisa:0,discountPaisa:0,returnPaisa:0,netSalesPaisa:0};items.set(productId,row);}return row;};
 for(const entry of entries){if(seen.has(entry.id))continue;seen.add(entry.id);if(entry.status==='cancelled'||entry.status==='pending')continue;
  if(entry.type==='sale'||entry.type==='cash-sale'){
   if(entry.itemsInvalid)throw Error('Correct invalid product details before exporting item sales.');
   if(!entry.items?.length){unitemizedSalesPaisa+=entry.amount;continue;}
   const subtotal=entry.items.reduce((sum,line)=>sum+line.amount,0),discount=entry.discountPaisa??0;
   if(!Number.isSafeInteger(subtotal)||subtotal<=0||!Number.isSafeInteger(discount)||discount<0||subtotal-discount!==entry.amount)throw Error('Invoice items do not reconcile with the sale total.');
   let cumulative=0,allocated=0;for(const line of entry.items){if(!Number.isSafeInteger(line.quantityPieces)||line.quantityPieces<1||!Number.isSafeInteger(line.amount)||line.amount<1)throw Error('Check invoice item quantities and totals.');cumulative+=line.amount;const share=Number((BigInt(discount)*BigInt(cumulative)+BigInt(Math.floor(subtotal/2)))/BigInt(subtotal)),part=share-allocated;allocated=share;const row=get(line.productId,dsrItemName(line));row.soldPieces+=line.quantityPieces;row.salesPaisa+=line.amount-part;row.discountPaisa+=part;}
  }else if(entry.type==='sale-return'){
   if(!entry.returnInfo){unitemizedReturnPaisa+=entry.amount;continue;}const info=entry.returnInfo,row=get(info.productId,info.productName);row.returnedPieces+=info.quantityPieces;row.returnPaisa+=entry.amount;
  }
 }
 for(const row of items.values()){row.netSalesPaisa=row.salesPaisa-row.returnPaisa;if(!Object.values(row).filter(v=>typeof v==='number').every(Number.isSafeInteger))throw Error('Item sales exceed the supported range.');}
 if(![unitemizedSalesPaisa,unitemizedReturnPaisa].every(Number.isSafeInteger))throw Error('Item sales exceed the supported range.');
 return {items:[...items.values()].sort((a,b)=>a.name.localeCompare(b.name)||a.productId.localeCompare(b.productId)),unitemizedSalesPaisa,unitemizedReturnPaisa};
}
