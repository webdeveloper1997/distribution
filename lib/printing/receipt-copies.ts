import {escpos} from './escpos';
import {MAX_PRINT_BYTES} from './rawbt';
import type {PrintDocument} from './formatter';
export type ReceiptCopyChoice='customer'|'office';
export function receiptCopies(document:PrintDocument,choice:ReceiptCopyChoice):PrintDocument[]{
 if(!['customer','office'].includes(choice))throw Error('Print one customer or office copy at a time.');
 const lines=document.lines.map(line=>({...line})),title=lines.findIndex(line=>line.text===document.title&&line.align==='center');lines.splice(title<0?0:title+1,0,{text:choice==='office'?'OFFICE COPY':'CUSTOMER COPY',align:'center',bold:true});return [{...document,lines,warnings:[...document.warnings]}];
}
export function encodePrintJob(documents:PrintDocument[],columns:number,textScale:1|2){
 if(documents.length!==1)throw Error('Print one copy at a time so it can be torn off.');const bytes=escpos(documents[0],columns,textScale);if(bytes.length>MAX_PRINT_BYTES)throw Error('This receipt is too long. Choose a shorter statement range.');return bytes;
}
