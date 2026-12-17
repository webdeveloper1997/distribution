import {payFinance} from './financing-writes';
import type {FinanceAccount} from './financing';
import {writeStaffTransfer} from './staff-transfer-writes';
import type {StaffTransfer} from './staff-transfers';
import {doc,runTransaction,serverTimestamp,setDoc,type Firestore} from './firestore';
import {parseRequest,requestId,expenseRow,type Approval} from './approval';
import {transferCash,recordDirectCash,appendReceiptAccounts} from './cash-account-writes';
import {adjustVendorBalance,vendorTransaction,type Vendor} from './vendor-writes';
import {setOfficeStock} from './inventory-writes';
import {writeExpense} from './expense-writes';
import {saveStockSale,checkBalance,type BalanceContext} from './trade-writes';
import {recorderName,referenceFields} from './document-numbers';
import {assignDocumentNumber} from './numbering';
import {appendNumberClaim} from './number-claims';
import {encodeEntry} from './entry-document';
import type {Entry} from './ledger';
import type {AccountProfile} from './account-access';

export async function enqueue(db:Firestore,uid:string,input:unknown){
 if(typeof navigator!=='undefined'&&navigator.onLine===false)throw Error('Connect before submitting an approval request.');
 const data=parseRequest(JSON.stringify(input)),body=JSON.stringify(data);
 await setDoc(doc(db,'approvalRequests',requestId(data)),{uid,body,status:'pending',submittedAt:serverTimestamp(),...(data.kind==='ledger'&&data.rows.length===1&&data.rows[0].walletReceipt?{walletAmount:data.rows[0].amount}:{})});
}
export async function decide(db:Firestore,actor:AccountProfile,scope:string,request:Approval,approve:boolean,context?:BalanceContext){
 if(actor.role!=='admin')throw Error('Only an admin can review transactions.');
 const uid=actor.uid,ref=doc(db,'approvalRequests',request.id),data=approve?parseRequest(request.body):null;
 if(data&&requestId(data)!==request.id)throw Error('Invalid request identifier.');
 const rows:Entry[]=[];
 if(data?.kind==='ledger'){
  if(!context)throw Error('Wait for the account to sync.');
  for(const row of data.rows){
   const number=row.type==='adjustment'?{}:referenceFields(await assignDocumentNumber(db,uid,scope,row.id,row.type,recorderName(actor)));
   rows.push({...row,...number,...(row.type!=='adjustment'?{submittedBy:request.uid}:{}),createdBy:uid,createdRole:'admin',status:'approved'});
  }
 }
 await runTransaction(db,async tx=>{
  const stored=(await tx.get(ref)).data();
  if(stored?.walletAmount!==undefined&&approve&&(data?.kind!=='ledger'||data.rows.length!==1||!data.rows[0].walletReceipt||data.rows[0].amount!==stored.walletAmount))throw Error('Wallet receipt and recovery amounts do not match.');
  if(stored?.status!=='pending'||stored.body!==request.body||stored.uid!==request.uid)throw Error('This request has changed or has already been reviewed.');
  if(data)switch(data.kind){
   case 'handover':{
    const row=(await tx.get(doc(db,'staffCashTransfers',data.transferId))).data();
    if(!row||row.status!=='pending'||row.recipientId!==request.uid||row.recipientKind!=='cash'||row.amount!==data.amount||row.senderId!==data.senderId||row.version!==data.version||row.date!==data.date)throw Error('Handover changed. Reject this request and ask for a fresh confirmation.');
    await writeStaffTransfer(db,actor,data.transferId,{...row,id:data.transferId} as StaffTransfer,'receive',undefined,'',tx);break;
   }
   case 'bank-payment':{
    const facility=(await tx.get(doc(db,'financeAccounts',data.financeId))).data();
    if(facility?.group!=='bank')throw Error('Select a bank facility.');
    await payFinance(db,uid,{...facility,id:data.financeId} as FinanceAccount,data,tx);break;
   }
   case 'transfer':await transferCash(db,uid,data,tx);break;
   case 'deposit':case 'withdrawal':await recordDirectCash(db,uid,data,tx);break;
   case 'expense':await writeExpense(db,actor,expenseRow(data,request.uid),null,tx);break;
   case 'purchase':case 'payment':await vendorTransaction(db,uid,data,tx);break;
   case 'adjustment':{
    const vendor=await tx.get(doc(db,'vendors',data.vendorId));
    if(!vendor.exists())throw Error('Vendor unavailable.');
    await adjustVendorBalance(db,uid,{...vendor.data(),id:data.vendorId} as Vendor,data,tx);break;
   }
   case 'move':{
    const product=await tx.get(doc(db,'inventoryProducts',data.productId));
    await setOfficeStock(db,uid,data.productId,data.version,(product.data()?.officePieces??0)+data.delta,tx);break;
   }
   case 'ledger':{
    const [first,second,third]=rows;
    const account=doc(db,'retailers',first.retailerId),party=(await tx.get(account)).data();
    if(!party||party.deletedAt||party.mergedInto||first.date<party.asOf||!context?.checks.some(c=>c.id===first.retailerId))throw Error('Account unavailable or date before opening.');
    let before=context.before;
    for(const row of (first.items?[second,third,first]:rows).filter(Boolean)){
     if(row.type==='adjustment')continue;
     row.customerBalanceBefore=before;
     before+=row.type==='sale'?row.amount:row.type==='recovery'?-row.amount:0;
     row.customerBalanceAfter=before;
    }
    if(first.items)await saveStockSale(db,uid,first,null,context,second,third,tx);
    else{
     await checkBalance(tx,db,context);
     for(const row of rows)if((await tx.get(doc(db,'entries',row.id))).exists())throw Error('Entry already recorded.');
     for(const row of rows){
      appendNumberClaim(tx,db,row,uid);appendReceiptAccounts(tx,db,null,row,uid);
      tx.set(doc(db,'entries',row.id),encodeEntry(row));
     }
     tx.update(account,{ledgerUpdatedAt:serverTimestamp()});
    }
   }
  }
  tx.update(ref,{status:approve?'approved':'cancelled',reviewedBy:uid,reviewedAt:serverTimestamp()});
 });
}
