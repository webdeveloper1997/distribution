import {makeDailyReport} from '../../lib/settlement-report';
import {entryStamp,expenseStamp,type SettlementReport} from '../../lib/settlement';
import type {Entry,Retailer} from '../../lib/ledger';
import type {Expense,Handover} from '../../lib/expenses';
export function summaryReportFixture(){
 const date='2026-12-06',names=['ZIC X7 10W-40 1L','Shell Helix HX7 10W-40 3L','S-Oil Super GT 20W-50 3L','ZIC M3 4T 20W-40 1L','ZIC M5 4T 10W-40 1L','Toyota Engine Oil 5W-30 4L','Honda Engine Oil 10W-30 1L','Oman Oil Optimo 20W-50 4L','Dezo D2 CF4 20W-50 8L','Taxx Coolant Concentrate 1L','AM Filter Engine Oil Filter','ZIC X9 5W-40 4L','Shell Rimula R4 15W-40 4L','Brake Oil DOT 3 250ml'],directory=new Map<string,Retailer>(),entries:Entry[]=[];
 for(let i=0;i<25;i++){
  const id='retailer-'+i,name=['Khan Auto','Islamabad Oil Centre','Kamran Motors','Ali Auto Service','Chaudhary Autos'][i%5]+' '+(i+1);directory.set(id,{id,name,area:'Ali Pur',phone:'',location:'',asOf:'2026-11-28',opening:[1000000,0,0,0]});
  const items=[i%14,(i+3)%14].map((n,j)=>({productId:'product-'+n,name:names[n],quantityPieces:1+(i+j)%4,piecesPerCarton:12,volumeMl:n===10?null:(names[n].match(/(\d+)ml/)?Number(names[n].match(/(\d+)ml/)![1]):Number(names[n].match(/(\d+)L/)?.[1]??1)*1000),priceBasis:'piece' as const,pricePaisa:65000+n*5000,amount:(65000+n*5000)*(1+(i+j)%4)})),discountPaisa=i%5===0?5000:0,common={retailerId:id,date,createdAt:date+'T10:00:00Z',note:'',dueDate:'',createdBy:i%3?'tajammul':'hassan',createdName:i%3?'Tajammul':'Hassan',createdRole:'salesman' as const,status:'approved' as const,cashCustody:'staff' as const};
  entries.push({...common,id:'sale-'+i,number:'INV-'+String(1000+i).padStart(6,'0'),type:i%5===4?'cash-sale':'sale',...(i%5===4?{paymentAccount:'cash' as const}:{}),amount:items.reduce((sum,line)=>sum+line.amount,0)-discountPaisa,discountPaisa,items});
  entries.push({...common,id:'recovery-'+i,number:'REC-'+String(1000+i).padStart(6,'0'),type:'recovery',amount:100000,paymentAccount:i%3===0?'albaraka-ct':i%3===1?'muhammad-easypaisa':'cash'});
 }
 const expenses=[{id:'food',origin:'dsr',date,categoryId:'food',categoryName:'Food',description:'Lunch during deliveries',amount:50000,account:'staff',staffId:'tajammul',staffName:'Tajammul',createdBy:'tajammul',createdName:'Tajammul',createdAt:date+'T13:00:00Z',status:'approved',version:1},{id:'fuel',origin:'dsr',date,categoryId:'fuel',categoryName:'Fuel',description:'Petrol for delivery route',amount:200000,account:'staff',staffId:'tajammul',staffName:'Tajammul',createdBy:'tajammul',createdName:'Tajammul',createdAt:date+'T13:00:00Z',status:'approved',version:1}] as Expense[],handovers=[{id:'handover',date,staffId:'tajammul',staffName:'Tajammul',amount:1200000,note:''}] as Handover[];
 const report:SettlementReport={date,version:1,approvedBy:'admin',approvedName:'Muhammad',approvedAt:date+'T18:00:00+05:00',entryVersions:Object.fromEntries(entries.map(e=>[e.id,entryStamp(e)])),expenseVersions:Object.fromEntries(expenses.map(e=>[e.id,expenseStamp(e)])),handoverIds:handovers.map(h=>h.id)};
 return makeDailyReport(report,entries,directory,expenses,handovers,[]);
}
