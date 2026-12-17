import {money} from './ledger';
import {cashAccountName} from './cash-accounts';
import type {DailyReport,ReportAccount} from './settlement-report';
export type ReportDraw={kind:'text';value:string;x:number;y:number;size:number;bold?:boolean;color?:string;right?:boolean}|{kind:'box';x:number;y:number;width:number;height:number;color:string};
export const REPORT_WIDTH=1200,REPORT_HEIGHT=1697;
const LEFT=44,RIGHT=1156,BOTTOM=1600,GREEN='#153f33',INK='#20392f',MUTED='#61746a',PALE='#f1f5ed';
type Measure=(value:string,size:number,bold:boolean)=>number;
// Fixed readable type, measured wrapping and repeated headers; never drop rows to meet a page target.
export function layoutDailyReport(report:DailyReport,measure:Measure):ReportDraw[][]{const standard=drawDailyReport(report,measure,false);return standard.length<=2?standard:drawDailyReport(report,measure,true);}
function drawDailyReport(report:DailyReport,measure:Measure,compact:boolean):ReportDraw[][]{
 const STEP=compact?21:23,PAD=compact?8:12,BODY=compact?18:19,NAME_WIDTH=compact?170:200,DETAIL_X=compact?223:263,DETAIL_WIDTH=compact?377:337;
 const pages:ReportDraw[][]=[];let page:ReportDraw[]=[],y=0;
 function text(value:string,x:number,at:number,size=20,bold=false,color=INK,right=false){page.push({kind:'text',value,x,y:at,size,bold,color,right});}
 function box(x:number,at:number,width:number,height:number,color:string){page.push({kind:'box',x,y:at,width,height,color});}
 function wrap(value:string,width:number,size=20,bold=false){const out:string[]=[];for(const paragraph of value.split('\n')){let line='';for(const word of paragraph.split(/\s+/).filter(Boolean)){if(line&&measure(line+' '+word,size,bold)>width){out.push(line);line='';}if(measure(word,size,bold)>width){for(const ch of word){if(line&&measure(line+ch,size,bold)>width){out.push(line);line='';}line+=ch;}}else line+=(line?' ':'')+word;}out.push(line);}return out;}
 function start(){if(pages.length>=100)throw Error('This DSR is too large to export on this device.');page=[];pages.push(page);const metadata=wrap(`${report.accounts.length} accounts · PKR · Approved by ${report.approvedName}`,RIGHT-LEFT,18);const headerHeight=126+(metadata.length-1)*23;box(0,0,1200,headerHeight,GREEN);text('CHAUDHARY TRADERS',LEFT,35,20,true,'#d3ecab');text('DAILY SALES REPORT',LEFT,77,32,true,'#fff');text(report.date,RIGHT,38,25,true,'#fff',true);text('ALL STAFF · APPROVED',RIGHT,76,17,true,'#d3ecab',true);metadata.forEach((line,i)=>text(line,LEFT,108+i*23,18,false,'#fff'));y=headerHeight+24;}
 function ensure(height:number){if(y+height>BOTTOM)start();}
 function tableHead(){box(LEFT-10,y-21,RIGHT-LEFT+20,40,'#e6eddf');['RETAILER','GOODS · PKR/PIECE','BILL','CASH','ONLINE','BALANCE'].forEach((label,i)=>text(label,[LEFT,DETAIL_X,738,863,1008,RIGHT][i],y+4,17,true,GREEN,i>1));y+=33;}
 type CellLine={value:string;size:number;bold?:boolean};
 function cell(value:string,width:number,size=BODY,bold=false):CellLine[]{return wrap(value,width,size,bold).map(value=>({value,size,bold}));}
 function accountLines(account:ReportAccount){
  const details:CellLine[]=[],authors=new Map<string,typeof account.records>();
  for(const record of account.records)authors.set(record.author,[...(authors.get(record.author)??[]),record]);
  for(const [author,records] of authors){
   details.push(...cell(author+' · '+records.map(r=>r.reference+(r.kind==='Cash sale'?' (cash)':r.kind==='Adjustment'?' (adjustment '+money(r.amount)+')':r.kind==='Note change'?' (note)':'')).join(' / '),DETAIL_WIDTH,17,true));
   for(const record of records){if(record.goods.length&&records.filter(r=>r.goods.length).length>1)details.push(...cell(record.reference+' · '+record.kind,DETAIL_WIDTH,17,true));for(const goods of record.goods)details.push(...cell(goods.replace(/ · (\d+) pcs × ([\d,.]+)$/g,(_,pieces,price)=>'\n'+pieces+(Number(pieces)===1?' piece':' pieces')+' · '+price+' PKR/pc').replace(/ · (\d+) pieces \((\d+) cartons \+ (\d+) loose\)/g,(_,pieces,cartons,loose)=>' · '+(Number(cartons)?`${cartons} ctn${Number(loose)?' + '+loose+' pcs':''}`:`${pieces} pcs`)),DETAIL_WIDTH));if(record.discount)details.push(...cell(record.reference+' discount '+money(record.discount),DETAIL_WIDTH,17));if(record.note)details.push(...cell(record.note,DETAIL_WIDTH));}
  }
  return details.length?details:cell('—',DETAIL_WIDTH);
 }
 start();tableHead();
 for(const [index,account] of report.accounts.entries()){
  const receipts=new Map<string,number>();for(const record of account.records)if(['Recovery','Cash sale'].includes(record.kind))receipts.set(record.payment||'Unassigned',(receipts.get(record.payment||'Unassigned')??0)+record.amount);
  const paymentLabel=(name:string)=>name==='Albaraka Chaudhary Traders'?'Albaraka CT':name==='Muhammad Easypaisa'?'M. Easypaisa':name;
  const online=[...receipts].filter(([name])=>name!=='Cash').flatMap(([name,amount])=>[...cell(paymentLabel(name),139,17),...cell(money(amount),139,19,true)]);
  const names=[...cell(account.name,NAME_WIDTH,compact?20:21,true),...(account.customer?cell('Customer',NAME_WIDTH,17):[]),...cell('Opening '+money(account.opening),NAME_WIDTH,17)];
  const cols=[names,accountLines(account),cell(money(account.credit+account.cashSales),122),cell(money(account.cash),116),online.length?online:cell('—',139),cell(money(account.balance),139,19,true)];
  let offset=0;const count=Math.max(...cols.map(c=>c.length));if(y+count*STEP+PAD>BOTTOM&&count*STEP+PAD<=BOTTOM-183){start();tableHead();}
  while(offset<count){if(y+55>BOTTOM){start();tableHead();}const available=Math.max(1,Math.floor((BOTTOM-y-PAD)/STEP)),take=Math.min(count-offset,available),height=take*STEP+PAD;box(LEFT-10,y-PAD,RIGHT-LEFT+20,height,index%2?PALE:'#fff');
   cols.forEach((lines,column)=>{const xs=[LEFT,DETAIL_X,738,863,1008,RIGHT],segment=lines.slice(offset,offset+take);if(offset&&column===0&&!segment.length)segment.push(...cell(account.name+' (cont.)',NAME_WIDTH,17,true).slice(0,take));segment.forEach((line,i)=>text(line.value,xs[column],y+PAD+i*STEP,line.size,!!line.bold,column===1?MUTED:INK,column>1));});
   box(LEFT-10,y+height-PAD-1,RIGHT-LEFT+20,1,'#dfe7d9');y+=height;offset+=take;if(offset<count){start();tableHead();}
  }
 }
 if(!report.accounts.length){text('No account entries on this date.',LEFT,y+18,20,false,MUTED);y+=55;}
 y+=14;
 // Balanced two-column item totals retain sold and returned quantities, with
 // net amounts after allocated discounts and return credits. No rows are dropped.
 const summary=report.itemSales;
 if(summary&&(summary.items.length||summary.unitemizedSalesPaisa||summary.unitemizedReturnPaisa)){
  const items=[...summary.items.map(item=>({name:item.name,quantity:String(item.soldPieces),amount:item.netSalesPaisa,returned:item.returnedPieces})),...((summary.unitemizedSalesPaisa||summary.unitemizedReturnPaisa)?[{name:'Earlier sales / returns without product details',quantity:'—',amount:summary.unitemizedSalesPaisa-summary.unitemizedReturnPaisa,returned:0}]:[])];
  function itemHead(continued=false,firstHeight=40){ensure(70+Math.min(firstHeight,BOTTOM-260));text('ITEM-WISE SALES'+(continued?' (cont.)':''),LEFT,y+20,20,true,GREEN);y+=42;for(const x of [LEFT,621]){box(x-8,y-18,543,30,'#e6eddf');text('PRODUCT',x,y+3,17,true,GREEN);text('SOLD PCS',x+370,y+3,17,true,GREEN,true);text('NET PKR',x+523,y+3,17,true,GREEN,true);}y+=28;}
  const half=Math.ceil(items.length/2),firstHeight=Math.max(...[items[0],items[half]].map(item=>item?Math.max(wrap(item.name,305,BODY).length+(item.returned?1:0),wrap(item.quantity,60,18,true).length,wrap(money(item.amount),139,18,true).length):0))*STEP+PAD;itemHead(false,firstHeight);
  for(let i=0;i<half;i++){
   const pair=[items[i],items[i+half]],lines=pair.map(item=>item?[...wrap(item.name,305,BODY),...(item.returned?[`Returned: ${item.returned} pcs`]:[])]:[]),quantities=pair.map(item=>item?wrap(item.quantity,60,18,true):[]),amounts=pair.map(item=>item?wrap(money(item.amount),139,18,true):[]),count=Math.max(...[...lines,...quantities,...amounts].map(l=>l.length)),height=count*STEP+PAD;
   if(y+height>BOTTOM&&height<BOTTOM-260){start();itemHead(true,height);}let offset=0;
   while(offset<count){if(y+STEP+PAD>BOTTOM){start();itemHead(true);}const take=Math.min(count-offset,Math.max(1,Math.floor((BOTTOM-y-PAD)/STEP)));
    pair.forEach((item,column)=>{if(!item)return;const x=column?621:LEFT;box(x-8,y-STEP+8,543,take*STEP+PAD,i%2?PALE:'#fff');lines[column].slice(offset,offset+take).forEach((line,j)=>text(line,x,y+7+j*STEP,BODY,false,INK));quantities[column].slice(offset,offset+take).forEach((value,j)=>text(value,x+370,y+7+j*STEP,18,true,INK,true));amounts[column].slice(offset,offset+take).forEach((value,j)=>text(value,x+523,y+7+j*STEP,18,true,GREEN,true));});
    y+=take*STEP+PAD;offset+=take;if(offset<count){start();itemHead(true);}
   }
  }
  ensure(82);text('Sold pcs are before returns. Net PKR is after bill discounts and return credits.',LEFT,y+17,17,false,MUTED);y+=39;box(LEFT-8,y-17,RIGHT-LEFT+16,34,'#e6eddf');text('NET SALES TOTAL',LEFT,y+6,18,true,GREEN);text(money(report.totals.creditSales+report.totals.cashSales-report.totals.returns),RIGHT,y+6,20,true,GREEN,true);y+=43;
 }
 type Line={label:string;amount?:number;strong?:boolean};
 const labelWidth=(line:Line,width:number)=>line.amount===undefined?width-20:width-Math.max(170,measure(money(line.amount),20,true)+20);
 const PANEL_STEP=compact?22:25,PANEL_PAD=compact?8:12,TITLE_HEIGHT=compact?35:43;
 function panel(label:string,lines:Line[],x:number,width:number,at:number){let cursor=at;text(label.toUpperCase(),x,cursor+22,20,true,GREEN);cursor+=TITLE_HEIGHT;for(const line of lines){const parts=wrap(line.label,labelWidth(line,width),BODY,!!line.strong),height=parts.length*PANEL_STEP+PANEL_PAD;if(line.strong)box(x-8,cursor-5,width+8,height,'#e6eddf');parts.forEach((part,i)=>text(part,x,cursor+17+i*PANEL_STEP,BODY,!!line.strong,line.amount===undefined?MUTED:INK));if(line.amount!==undefined)text(money(line.amount),x+width-12,cursor+17,20,true,GREEN,true);cursor+=height;}return cursor;}
 // Pair measured panels on each page, keeping headings with their first row.
 function panels(leftTitle:string,left:Line[],rightTitle:string,right:Line[]){const split=(lines:Line[])=>lines.flatMap(line=>{const parts=wrap(line.label,labelWidth(line,535),BODY,!!line.strong),out:Line[]=[];for(let i=0;i<parts.length;i+=12)out.push({...line,label:parts.slice(i,i+12).join('\n'),amount:i===0?line.amount:undefined});return out;});left=split(left);right=split(right);let a=0,b=0,first=true;while(first||a<left.length||b<right.length){ensure(115);const top=y,width=535;function fit(lines:Line[],from:number){let used=TITLE_HEIGHT,n=0;for(const line of lines.slice(from)){const h=wrap(line.label,labelWidth(line,width),BODY,!!line.strong).length*PANEL_STEP+PANEL_PAD;if(top+used+h>BOTTOM)break;used+=h;n++;}return n;}
   const an=fit(left,a),bn=fit(right,b);if((a<left.length&&!an)||(b<right.length&&!bn)){start();continue;}let end=top;if(a<left.length||first)end=Math.max(end,panel(leftTitle+(first?'':' (cont.)'),left.slice(a,a+an),LEFT,width,top));if(b<right.length||first)end=Math.max(end,panel(rightTitle+(first?'':' (cont.)'),right.slice(b,b+bn),621,width,top));a+=an;b+=bn;y=end+20;first=false;if(a<left.length||b<right.length)start();}}
 const onlineTotal=Object.values(report.totals.online).reduce((n,v)=>n+v,0);
 const walletCash=(report.walletTransfers??[]).reduce((sum,t)=>sum+t.amount,0);
 panels('Day-end summary · PKR',[
  {label:'Credit sales',amount:report.totals.creditSales},...(report.totals.cashSales?[{label:'Cash sales',amount:report.totals.cashSales}]:[]),...(report.totals.discounts?[{label:'Discounts included in sales',amount:report.totals.discounts}]:[]),...(report.totals.returns?[{label:'Sales returns',amount:-report.totals.returns}]:[]),{label:'Total net sales',amount:report.totals.creditSales+report.totals.cashSales-report.totals.returns,strong:true},{label:'Recoveries',amount:report.totals.recoveries},{label:'Physical cash collected',amount:report.totals.cash},...report.channels.flatMap(c=>[{label:'Online · '+c.name,amount:c.received},...(c.refunds?[{label:c.name+' refunds',amount:-c.refunds}]:[]),...(c.expenses?[{label:c.name+' expenses',amount:c.expenses}]:[]),...(c.expenses||c.refunds?[{label:c.name+' net movement',amount:c.net}]:[])]),...(report.totals.unassigned?[{label:'Receipts without an account',amount:report.totals.unassigned}]:[]),{label:'Total received',amount:report.totals.cash+onlineTotal+report.totals.unassigned,strong:true},{label:'Total expenses',amount:report.totals.expenses}
 ],'Cash reconciliation',[
  {label:'Physical cash collected',amount:report.totals.cash},{label:'Less: staff cash expenses',amount:report.cash.staffExpenses},...(report.cash.companyExpenses?[{label:'Less: company Cash expenses',amount:report.cash.companyExpenses}]:[]),...(walletCash?[{label:'Less: cash moved to staff wallets',amount:walletCash}]:[]),{label:'Net physical cash',amount:report.cash.netCollected-walletCash,strong:true},{label:'Actual staff cash handed over',amount:report.cash.handedOver},...(report.cash.awaitingReceipt?[{label:'Verified cash awaiting receipt',amount:report.cash.awaitingReceipt}]:[]),...(report.cash.directReceipts?[{label:'Direct company Cash receipts',amount:report.cash.directReceipts}]:[]),{label:'Company Cash net movement',amount:report.cash.companyMovement,strong:true},{label:'Handovers are transfers, not additional sales or recoveries.'},...(report.approvedAt?[{label:'Approved '+new Date(report.approvedAt).toLocaleString('en-GB',{timeZone:'Asia/Karachi',dateStyle:'medium',timeStyle:'short'})+' · Pakistan time'}]:[])
 ]);
 const expenseLines:Line[]=report.expenses.map(e=>({label:`${e.categoryName} · ${e.description} · ${e.account==='staff'?'Staff cash · '+e.staffName:cashAccountName(e.account)} · ${e.createdName}`,amount:e.amount}));
 const handoverLines:Line[]=report.handovers.flatMap(h=>[{label:h.staffName,amount:h.amount},...(h.note?[{label:h.note}]:[])]);
 panels('Expense details',expenseLines.length?expenseLines:[{label:'No expenses.'}],'Cash handed over',handoverLines.length?handoverLines:[{label:'No staff cash handovers.'}]);

 if(walletCash)panels('Cash collected and transferred via staff wallets',(report.walletTransfers??[]).map(t=>({
  label:t.recipient+' · '+(t.verified?'Deposited to '+cashAccountName(t.account):t.account?'Awaiting confirmation in '+cashAccountName(t.account):'Held in staff wallet'),amount:t.amount
 })),'Wallet transfers',[{label:'Listed separately from retailer receipts.'}]);
 pages.forEach((p,i)=>{page=p;box(LEFT,1621,RIGHT-LEFT,1,'#dce6d9');text(`PKR · ${report.date} · Approved DSR v${report.version}`,LEFT,1655,17,false,MUTED);text(`Page ${i+1} of ${pages.length}`,RIGHT,1655,17,false,MUTED,true);});return pages;
}
