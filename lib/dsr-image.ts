import {money} from './ledger';
import {dsrTotals,type DSR} from './dsr';

// Draw text directly so manually typed Urdu and English use the browser's text shaping.
export async function dsrImage(report:DSR):Promise<File>{
 await document.fonts.ready;
 const canvas=document.createElement('canvas');canvas.width=1200;
 const context=canvas.getContext('2d');if(!context)throw Error('Image export is unavailable in this browser.');
 const ctx:CanvasRenderingContext2D=context;
 const font='Arial, sans-serif';
 function lines(value:string,width:number,size=22){ctx.font=`${size}px ${font}`;const out:string[]=[];for(const paragraph of value.split('\n')){let line='';for(const word of paragraph.split(/\s+/)){const next=line?line+' '+word:word;if(ctx.measureText(next).width>width&&line){out.push(line);line='';}if(ctx.measureText(word).width>width){for(const char of word){if(ctx.measureText(line+char).width>width){out.push(line);line='';}line+=char;}}else line=line?line+' '+word:word;}out.push(line);}return out;}
 const rowLines=report.rows.map(r=>({name:lines(r.name,270),details:lines([r.goods,r.note&&`Note: ${r.note}`].filter(Boolean).join('\n')||'—',270)}));
 const expenseLines=lines(report.expenseNote||'No expenses',1050);
 const headerLines=[lines(report.route,680,28),lines(report.salesman,680,24)];
 const headerHeight=210+(headerLines[0].length+headerLines[1].length)*36;
 const rowHeights=rowLines.map(r=>Math.max(r.name.length,r.details.length)*32+38);
 canvas.height=headerHeight+70+rowHeights.reduce((n,v)=>n+v,0)+690+expenseLines.length*32;
 if(canvas.height>30000)throw Error('This report is too long to export as one image. Shorten the goods descriptions.');
 ctx.fillStyle='#ffffff';ctx.fillRect(0,0,1200,canvas.height);
 function label(value:string,x:number,y:number,size=22,color='#213d34',bold=false,right=false){ctx.font=`${bold?'bold ':''}${size}px ${font}`;ctx.fillStyle=color;ctx.textAlign=right?'right':'left';ctx.direction=/[\u0600-\u06ff]/.test(value)?'rtl':'ltr';ctx.fillText(value,x,y);}
 ctx.fillStyle='#123f35';ctx.fillRect(0,0,1200,headerHeight);
 label('CHAUDHARY TRADERS',48,66,26,'#d3ecab',true);label('DAILY SALES REPORT',48,124,40,'#ffffff',true);
 label(report.date,1152,65,25,'#ffffff',true,true);
 let hy=180;for(const [i,group] of headerLines.entries()){label(i?'SALESMAN':'ROUTE',48,hy,17,'#d3ecab',true);for(const line of group){label(line,250,hy,i?24:28,'#ffffff');hy+=36;}hy+=8;}
 label(`${report.rows.length} retailers  •  ${report.reviewed?'REVIEWED':'SUBMITTED'}  •  Ref ${report.id.slice(0,8)}`,48,headerHeight-24,18,'#d3ecab');
 let y=headerHeight;
 const xs=[48,340,750,880,1010,1152];
 ctx.fillStyle='#eaf0e4';ctx.fillRect(0,y,1200,62);
 ['RETAILER','GOODS / NOTE','BILL','CASH','ONLINE','BALANCE'].forEach((v,i)=>label(v,xs[i],y+39,18,'#123f35',true,i>1));y+=62;
 report.rows.forEach((r,i)=>{ctx.fillStyle=i%2?'#f5f7f1':'#ffffff';ctx.fillRect(0,y,1200,rowHeights[i]);rowLines[i].name.forEach((line,n)=>label(line,xs[0],y+35+n*32,22));rowLines[i].details.forEach((line,n)=>label(line,xs[1],y+35+n*32,21,'#53685e'));[r.bill,r.cash,r.online,r.balance].forEach((v,n)=>label(v===null?'—':money(v),xs[n+2],y+35,19,'#213d34',false,true));y+=rowHeights[i];});
 y+=46;label('DAY-END SUMMARY · PKR',48,y,23,'#123f35',true);y+=42;
 const t=dsrTotals(report);
 const summary:[string,number][]=[['Total bills / sales',t.sales],['Physical cash received',t.cash],['Online received from retailers',t.online],['Total received',t.received],['Expenses paid from cash',report.expenses],...(report.deposited?[["Previously recorded cash transfer",report.deposited] as [string,number]]:[]),['Physical cash handed over',report.handedOver],['Cash still with salesman',t.held]];
 for(const [name,amount] of summary){ctx.fillStyle=name==='Cash still with salesman'?'#d3ecab':'#f5f7f1';ctx.fillRect(36,y-27,1128,48);label(name,52,y+5,23,'#123f35',true);label(money(amount),1148,y+5,24,'#123f35',true,true);y+=54;}
 y+=20;label('EXPENSE DETAILS',48,y,18,'#53685e',true);y+=34;expenseLines.forEach(line=>{label(line,48,y,22);y+=32;});
 y+=30;label('Reported balances are handwritten figures supplied by the salesman.',48,y,18,'#53685e');y+=30;label('Retailer account entries are recorded separately after review.',48,y,18,'#53685e');
 const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Could not create report image.')),'image/png'));
 return new File([blob],`DSR-${report.date}-${report.id.slice(0,8)}.png`,{type:'image/png'});
}
export function downloadImage(file:File){const url=URL.createObjectURL(file);const a=document.createElement('a');a.href=url;a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);}
