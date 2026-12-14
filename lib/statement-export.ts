import {statementBalanceType,type Statement} from './account-statement';
import {main,packageWorkbook,xml} from './excel-workbook';
import {money} from './ledger';
import {imagePagesPdf} from './report-pdf';
import {STOCK_EXCEL_TYPE} from './inventory-export';

const headers=['Date','Details','Reference','Debit (PKR)','Credit (PKR)','Balance (PKR)','Balance type'];
function dataRows(s:Statement){
 const balance=(n:number)=>[Math.abs(n)/100,statementBalanceType(n,s.kind)];
 return [[s.from,'Balance brought forward','','','',...balance(s.opening)],...s.rows.map(r=>[r.date,r.description,r.reference,r.debit/100,r.credit/100,...balance(r.balance)]),[s.to,'Closing balance','','','',...balance(s.closing)]];
}
export function statementExcel(s:Statement,testing=false){
 const rows=[[testing?'TEST · Chaudhary Traders':'Chaudhary Traders'],[s.kind+' ledger',s.name],[s.from+' to '+s.to,...(s.includesPending?['Includes pending receipts']:[])],headers,...dataRows(s)];
 const sheetRows=rows.map((row,i)=>'<row r="'+(i+1)+'">'+row.map((value,j)=>{const ref=String.fromCharCode(65+j)+(i+1);return typeof value==='number'?'<c r="'+ref+'" s="2"><v>'+value+'</v></c>':'<c r="'+ref+'" t="inlineStr" s="'+(i===3?1:0)+'"><is><t xml:space="preserve">'+xml(value)+'</t></is></c>';}).join('')+'</row>').join('');
 const widths=[18,42,35,18,18,20,18].map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join('');
 return packageWorkbook('Account ledger','<worksheet xmlns="'+main+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="4" topLeftCell="A5" state="frozen"/></sheetView></sheetViews><cols>'+widths+'</cols><sheetData>'+sheetRows+'</sheetData></worksheet>');
}
async function statementPdf(s:Statement,testing:boolean){
 const rows=dataRows(s),pages=[],perPage=32;
 for(let start=0;start<rows.length;start+=perPage){
  const canvas=document.createElement('canvas');canvas.width=1240;canvas.height=1754;
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('PDF generation is unavailable.');
  ctx.fillStyle='white';ctx.fillRect(0,0,1240,1754);
  function text(value:string,x:number,y:number,width:number,size=22,bold=false,right=false){ctx!.fillStyle='#183932';ctx!.font=(bold?'600 ':'')+size+'px sans-serif';ctx!.textAlign=right?'right':'left';ctx!.fillText(value,x,y,width);}
  text(testing?'TEST · Chaudhary Traders':'Chaudhary Traders',52,63,1090,29,true);
  text(s.kind+' ledger · '+s.name,52,120,1130,35,true);
  text(s.from+' to '+s.to+'   |   PKR'+(s.includesPending?'   |   Includes pending receipts':''),52,161,1120);
  const cols=[52,193,466,807,980,1186],widths=[135,263,175,145,157,190];
  ctx.fillStyle='#dcebe6';ctx.fillRect(42,192,1156,48);
  ['Date','Details','Reference','Debit','Credit','Balance (PKR)'].forEach((h,i)=>text(h,cols[i],224,widths[i],22,true,i>2));
  rows.slice(start,start+perPage).forEach((r,index)=>{
   const y=277+index*42;if(index%2===1){ctx.fillStyle='#f2f6f4';ctx.fillRect(42,y-30,1156,42);}
   const formatted=[r[0],r[1],r[2],r[3]?money(Math.round(Number(r[3])*100)):'–',r[4]?money(Math.round(Number(r[4])*100)):'–',money(Math.round(Number(r[5])*100))];
   formatted.slice(0,5).forEach((v,i)=>text(String(v),cols[i],y,widths[i],21,r[1]==='Closing balance',i>2));
   const showBalanceType=s.kind!=='Bank'||r[6]!=='Available';
   text('PKR '+money(Math.round(Number(r[5])*100)),cols[5],showBalanceType?y-10:y,widths[5],20,r[1]==='Closing balance',true);
   if(showBalanceType)text(String(r[6]),cols[5],y+9,widths[5],17,false,true);
  });
  text('Page '+(pages.length+1)+' of '+Math.ceil(rows.length/perPage),1186,1692,340,19,false,true);
  const blob=await new Promise<Blob>((ok,fail)=>canvas.toBlob(b=>b?ok(b):fail(Error('Could not prepare PDF.')),'image/jpeg',0.91));
  pages.push({jpeg:new Uint8Array(await blob.arrayBuffer()),width:1240,height:1754});canvas.width=canvas.height=0;
 }
 return imagePagesPdf(pages);
}
export async function statementFile(s:Statement,format:'pdf'|'xlsx',testing:boolean){
 const fileName=(testing?'TEST-':'')+s.kind+'-'+s.name.replace(/[^\p{L}\p{N}._-]+/gu,'-').slice(0,75)+'-'+s.from+'-'+s.to+'.'+format;
 return new File([format==='pdf'?await statementPdf(s,testing):statementExcel(s,testing)],fileName,{type:format==='pdf'?'application/pdf':STOCK_EXCEL_TYPE});
}
