'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {money} from '@/lib/ledger';
import {cashAccountName} from '@/lib/cash-accounts';
import {formatUnitPrice} from '@/lib/price-input';
import type {TradeLine} from '@/lib/stock-trade';
import {useAccount} from './auth-gate';
import {loadPrinterConfig} from '@/lib/printing/config';
import {previewText,type PrintDocument} from '@/lib/printing/formatter';
import {androidDevice,browserPrint,createPrintLauncher} from '@/lib/printing/rawbt';
import {escpos} from '@/lib/printing/escpos';
import {renderReceiptCanvas} from '@/lib/receipt-image';
import {vendorInvoiceModel,type VendorReceiptRecord} from '@/lib/vendor-invoice';

export type VendorReceiptData=VendorReceiptRecord;
function vendorDocument(row:VendorReceiptData,name:string,testing:boolean):PrintDocument{
 const title=row.kind==='purchase'?'Purchase invoice':'Vendor payment receipt';
 const lines=[{text:'Chaudhary Traders',bold:true},{text:title,bold:true},...(testing?[{text:'TEST DOCUMENT'}]:[]),{text:'Vendor: '+name,bold:true},{text:row.number},{text:row.date}];
 for(const item of row.items??[])lines.push({text:item.name,bold:true},{text:item.quantityPieces+' pcs · Rs '+formatUnitPrice(item)+' / '+item.priceBasis+' · Rs '+money(item.amount)});
 lines.push({text:(row.kind==='purchase'?'Purchase total':'Paid')+' · Rs '+money(row.amount),bold:true},{text:row.account?'Paid from '+cashAccountName(row.account):row.payment==='advance'?'Vendor advance':'Credit purchase'});
 if(row.advanceAppliedPaisa)lines.push({text:'Advance applied · Rs '+money(row.advanceAppliedPaisa)});
 if(row.note)lines.push({text:row.note});
 lines.push({text:(row.balanceAfter<0?'Advance remaining':'Remaining payable')+' · Rs '+money(Math.abs(row.balanceAfter)),bold:true});
 return {title,lines,warnings:[]};
}
export default function VendorReceipt({row,name}:{row:VendorReceiptData;name:string}){
 const {testing,scope}=useAccount(),documentModel=useMemo(()=>vendorDocument(row,name,!!testing),[row,name,testing]);
 const canvas=useRef<HTMLCanvasElement>(null),launcher=useRef(createPrintLauncher()),[file,setFile]=useState<File|null>(null),[error,setError]=useState('');
 useEffect(()=>{
  const sheet=canvas.current,ctx=sheet?.getContext('2d');if(!sheet||!ctx)return;let active=true;
  setFile(null);setError('');
  if(row.kind==='purchase'){
   const model=vendorInvoiceModel(row,name);
   void renderReceiptCanvas(model.entry,model.party,row.balanceAfter,!!testing,undefined,undefined,model.presentation).then(rendered=>{
    if(!active)return;sheet.width=rendered.width;sheet.height=rendered.height;ctx.drawImage(rendered,0,0);
    sheet.toBlob(blob=>{if(active&&blob)setFile(new File([blob],row.number+'.png',{type:'image/png'}));},'image/png');
   }).catch(reason=>{if(active)setError((reason as Error).message);});
   return()=>{active=false;};
  }
  const rows:{text:string;bold:boolean}[]=[];
  for(const line of documentModel.lines){
   ctx.font=(line.bold?'bold ':'')+'28px sans-serif';let text='';
   for(const word of line.text.split(/\s+/)){
    if(text&&ctx.measureText(text+' '+word).width>744){rows.push({text,bold:!!line.bold});text='';}
    for(const ch of (text?' ':'')+word){if(ctx.measureText(text+ch).width>744){rows.push({text,bold:!!line.bold});text='';}text+=ch;}
   }
   rows.push({text,bold:!!line.bold});
  }
  sheet.width=820;sheet.height=72+rows.length*44;ctx.fillStyle='white';ctx.fillRect(0,0,sheet.width,sheet.height);ctx.fillStyle='#184538';ctx.fillRect(0,0,sheet.width,116);
  rows.forEach((line,i)=>{ctx.font=(line.bold?'bold ':'')+'28px sans-serif';ctx.fillStyle=i<2?'white':'#193e34';ctx.fillText(line.text,36,52+i*44);});
  sheet.toBlob(blob=>{if(active&&blob)setFile(new File([blob],row.number+'.png',{type:'image/png'}));},'image/png');
  return()=>{active=false;};
 },[documentModel,row,name,testing]);
 return <div className="vendor-receipt"><canvas ref={canvas} role="img" aria-label={documentModel.lines.map(l=>l.text).join('. ')} style={{width:'100%',height:'auto'}}/><button className="primary full" disabled={!file} onClick={async()=>{
  if(!file)return;try{if(navigator.canShare?.({files:[file]}))await navigator.share({files:[file],title:documentModel.title});else{const url=URL.createObjectURL(file),link=document.createElement('a');link.href=url;link.download=file.name;link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}}catch(e){if((e as Error).name!=='AbortError')setError((e as Error).message);}
 }}>Share vendor receipt image</button><button className="secondary full" onClick={()=>{try{const cfg=loadPrinterConfig(scope);if(androidDevice(navigator.userAgent)&&cfg.enabled)launcher.current(escpos(documentModel,cfg.columns,cfg.textScale),{android:true,launch:url=>location.assign(url)});else browserPrint(previewText(documentModel,cfg.columns),cfg.columns);}catch(e){setError((e as Error).message);}}}>Print receipt</button>{error&&<p role="alert">{error}</p>}</div>;
}
