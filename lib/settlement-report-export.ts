import {imagePagesPdf} from './report-pdf';
import type {DailyReport} from './settlement-report';
import {layoutDailyReport,REPORT_WIDTH as WIDTH,REPORT_HEIGHT as HEIGHT} from './settlement-report-layout';
export async function exportDailyReport(report:DailyReport){
 await document.fonts.ready;const canvas=document.createElement('canvas');canvas.width=WIDTH;canvas.height=HEIGHT;const ctx=canvas.getContext('2d');if(!ctx)throw Error('Report export is unavailable on this device.');
 const font=(size:number,bold=false)=>`${bold?'700':'400'} ${size}px Arial, sans-serif`;
 const pages=layoutDailyReport(report,(value,size,bold)=>{ctx.font=font(size,bold);return ctx.measureText(value).width;});
 const images:File[]=[],jpegs:{jpeg:Uint8Array;width:number;height:number}[]=[];
 for(let i=0;i<pages.length;i++){canvas.width=WIDTH;ctx.fillStyle='#fff';ctx.fillRect(0,0,WIDTH,HEIGHT);for(const draw of pages[i]){if(draw.kind==='box'){ctx.fillStyle=draw.color;ctx.fillRect(draw.x,draw.y,draw.width,draw.height);}else{ctx.font=font(draw.size,draw.bold);ctx.fillStyle=draw.color??'#20392f';ctx.textAlign=draw.right?'right':'left';ctx.direction=/[\u0600-\u06ff]/.test(draw.value)?'rtl':'ltr';ctx.fillText(draw.value,draw.x,draw.y);}}
  const blob=async(type:string)=>new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Could not generate the report.')),type,0.94));images.push(new File([await blob('image/png')],`DSR-${report.date}-${i+1}.png`,{type:'image/png'}));jpegs.push({jpeg:new Uint8Array(await(await blob('image/jpeg')).arrayBuffer()),width:WIDTH,height:HEIGHT});await new Promise(resolve=>setTimeout(resolve,0));
 }
 const pageImages=[...images];
 // Prefer one complete shareable image when it fits a conservative mobile canvas
 // budget. Larger reports keep every page and always have a complete PDF.
 if(images.length>1&&images.length*HEIGHT<=10000&&typeof createImageBitmap==='function'){
  try{canvas.width=WIDTH;canvas.height=pageImages.length*HEIGHT;for(let i=0;i<pageImages.length;i++){const bitmap=await createImageBitmap(pageImages[i]);ctx.drawImage(bitmap,0,i*HEIGHT);bitmap.close();}const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Combined image unavailable.')),'image/png'));images.splice(0,images.length,new File([blob],`DSR-${report.date}.png`,{type:'image/png'}));}catch{/* Page images and the full PDF remain available on smaller devices. */}
 }
 canvas.width=1;canvas.height=1;return {images,pages:pageImages,pdf:new File([imagePagesPdf(jpegs).buffer],`DSR-${report.date}.pdf`,{type:'application/pdf'})};
}
