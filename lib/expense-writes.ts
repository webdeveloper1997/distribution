import {postTransaction} from './post-transaction';
import {doc,runTransaction,serverTimestamp,increment,writeBatch,type Firestore} from './firestore';
import {hasAdminPermissions,type AccountProfile} from './account-access';
import {recorderName} from './document-numbers';
import {expenseEffect,validateExpense,type Expense,type ExpenseCategory} from './expenses';
function expenseMovement(tx:any,db:Firestore,uid:string,expense:Expense,account:string,delta:number){if(account.startsWith('staff:')||!delta)return;tx.set(doc(db,'cashMovements',`expense-${expense.id}-${expense.version}-${account}`),{kind:'expense',account,amount:Math.abs(delta),direction:delta<0?'out':'in',expenseId:expense.id,expenseVersion:expense.version,date:expense.date,note:expense.categoryName+' · '+expense.description,createdBy:uid,createdAt:serverTimestamp()});}
export async function saveExpenseCategory(db:Firestore,uid:string,input:ExpenseCategory){if(!input.name.trim()||input.name.trim().length>100||typeof input.active!=='boolean'||typeof input.staffAllowed!=='boolean')throw Error('Enter a category name and valid permissions.');await runTransaction(db,async tx=>{await tx.get(doc(db,'expenseCategories',input.id));tx.set(doc(db,'expenseCategories',input.id),{name:input.name.trim(),active:input.active,staffAllowed:input.staffAllowed,updatedBy:uid,updatedAt:serverTimestamp()});});}
export async function writeExpense(db:Firestore,profile:AccountProfile,input:Expense,expected:Expense|null,outer?:import('./firestore').Transaction){
 validateExpense(input);const managed=hasAdminPermissions(profile.role),key=(e:Expense)=>e.account==='staff'?'staff:'+e.staffId:e.account;
 await postTransaction(outer,db,async tx=>{
  const ref=doc(db,'expenses',input.id),existing=await tx.get(ref),category=await tx.get(doc(db,'expenseCategories',input.categoryId));const current=existing.exists()?{...existing.data(),id:input.id} as Expense:null;
  if(expected?(!current||current.version!==expected.version):!!current)throw Error('This expense changed. Reopen it before saving.');
  if(current&&current.origin!==input.origin)throw Error('Expense origin cannot change.');
  if(current?.status==='cancelled'||!managed&&current&&(current.status!=='pending'||current.createdBy!==profile.uid))throw Error('Only your own pending expenses can be edited.');
  if(!category.exists()||!category.data()!.active||!managed&&!category.data()!.staffAllowed||input.staffVisible&&!category.data()!.staffAllowed)throw Error('Choose an available category.');
  if(!managed&&(input.account!=='staff'||input.staffId!==profile.uid||!input.staffVisible))throw Error('Staff expenses must use your own collections.');
  const editedAt=new Date().toISOString();
  const next:Expense={...input,...(!current?{origin:input.origin??'expenses'}:{}),categoryName:category.data()!.name,status:current?.status??(managed?'approved':'pending'),createdBy:current?.createdBy??profile.uid,createdName:current?.createdName??recorderName(profile),createdAt:current?.createdAt??input.createdAt,staffVisible:current?.staffVisible??input.staffVisible,version:(current?.version??0)+1,...(current?{updatedBy:profile.uid,updatedAt:editedAt,revisions:[...(current.revisions??[]),{date:current.date,categoryId:current.categoryId,categoryName:current.categoryName,amount:current.amount,description:current.description,account:current.account,staffId:current.staffId,staffName:current.staffName,editedAt}]}:{})};
  if(current&&(current.createdBy!==next.createdBy||current.staffVisible!==next.staffVisible))throw Error('Expense ownership cannot change.');
  const keys=new Set([...(current?[key(current)]:[]),key(next)]),balances=new Map<string,number>();for(const k of keys){const s=await tx.get(doc(db,k.startsWith('staff:')?'staffCashAccounts':'cashAccounts',k.replace(/^staff:/,'')));balances.set(k,s.data()?.balance??0);}
  for(const k of keys){const delta=expenseEffect(next,k)-expenseEffect(current,k);if(!delta)continue;if(!k.startsWith('staff:')&&(balances.get(k)??0)+delta<0)throw Error('Insufficient confirmed funds. Confirm collections before paying this expense.');tx.set(doc(db,k.startsWith('staff:')?'staffCashAccounts':'cashAccounts',k.replace(/^staff:/,'')),{balance:increment(delta),pending:increment(0),operationKind:'expense',operationId:input.id,updatedBy:profile.uid,updatedAt:serverTimestamp()},{merge:true});expenseMovement(tx,db,profile.uid,next,k,delta);}
  const {id:_,...data}=next;tx.set(ref,data);
 });
}
// Verified staff expenses can precede collection approval; the staff wallet then
// temporarily carries a debit. Company cash/bank balances still cannot overdraw.
export async function reviewExpense(db:Firestore,uid:string,expected:Expense,decision:'approved'|'cancelled'){
 await runTransaction(db,async tx=>{const ref=doc(db,'expenses',expected.id),snapshot=await tx.get(ref);if(!snapshot.exists())throw Error('Expense missing.');const current={...snapshot.data(),id:expected.id} as Expense;if(current.version!==expected.version||current.status==='cancelled'||decision==='approved'&&current.status!=='pending')throw Error('This expense changed. Refresh before reviewing.');
  const next={...current,status:decision,version:current.version+1},k=current.account==='staff'?'staff:'+current.staffId:current.account,accountRef=doc(db,current.account==='staff'?'staffCashAccounts':'cashAccounts',current.account==='staff'?current.staffId:current.account),delta=expenseEffect(next,k)-expenseEffect(current,k),account=current.account!=='staff'&&delta<0?await tx.get(accountRef):null;if(current.account!=='staff'&&delta<0&&(account?.data()?.balance??0)+delta<0)throw Error('Insufficient confirmed funds. Confirm cash collections first.');if(delta)tx.set(accountRef,{balance:increment(delta),pending:increment(0),operationKind:'expense',operationId:expected.id,updatedBy:uid,updatedAt:serverTimestamp()},{merge:true});expenseMovement(tx,db,uid,next,k,delta);tx.update(ref,{status:decision,version:current.version+1,reviewedBy:uid,reviewedAt:serverTimestamp()});
 });
}

export async function submitStaffExpense(db:Firestore,profile:AccountProfile,input:Expense){
 if(hasAdminPermissions(profile.role))throw Error('Use the approved expense workflow.');validateExpense(input);if(input.account!=='staff'||input.staffId!==profile.uid||!input.staffVisible)throw Error('Use your own staff collections.');const batch=writeBatch(db),{id,...data}=input;batch.set(doc(db,'expenses',id),{...data,origin:input.origin??'expenses',status:'pending',version:1,createdBy:profile.uid,createdName:recorderName(profile)});return batch.commit();
}
