import {cashAccountId,type CashAccountId} from './cash-accounts';
import {today} from './ledger';
export type ExpenseCategory={id:string;name:string;staffAllowed:boolean;active:boolean};
export const SUPPLY_EXPENSE_CATEGORY={id:'supply-business-expenses',name:'Supply Business Expenses',staffAllowed:false} as const;
export type Expense={origin?:'dsr'|'expenses';id:string;date:string;categoryId:string;categoryName:string;amount:number;description:string;account:CashAccountId|'staff';staffId:string;staffName:string;staffVisible:boolean;status:'pending'|'approved'|'cancelled';createdBy:string;createdName:string;createdAt:string;version:number;updatedBy?:string;updatedAt?:string;reviewedBy?:string;reviewedAt?:unknown;revisions?:Record<string,unknown>[]};
export type StaffCash={id:string;balance:number;pending:number};
export type Handover={id:string;dsrRequestId?:string;date:string;staffId:string;staffName:string;amount:number;note:string;createdBy:string;createdName:string;createdAt:unknown};
export function validBusinessDate(date:string){return /^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date+'T12:00:00Z'))&&new Date(date+'T12:00:00Z').toISOString().slice(0,10)===date&&date<=today();}
export function validateExpense(input:Expense){if(input.origin!==undefined&&!['dsr','expenses'].includes(input.origin)||!validBusinessDate(input.date)||!input.categoryId||input.categoryId.includes('/')||!input.categoryName.trim()||!Number.isSafeInteger(input.amount)||input.amount<1||input.amount>10000000000||!input.description.trim()||input.description.length>1000||!cashAccountId(input.account)&&input.account!=='staff'||input.account==='staff'&&!input.staffId||input.account!=='staff'&&input.staffId||input.staffVisible!==(input.account==='staff'))throw Error('Check the expense date, category, amount, description and paying source.');return input;}
export function expenseEffect(expense:Expense|null,key:string){return expense?.status==='approved'&&(expense.account==='staff'?'staff:'+expense.staffId:expense.account)===key?-expense.amount:0;}
export const DEFAULT_EXPENSE_CATEGORIES=[{id:'food',name:'Food',staffAllowed:true},{id:'petrol',name:'Petrol',staffAllowed:true},{id:'parking-tolls',name:'Parking and tolls',staffAllowed:true},{id:'salaries',name:'Salaries',staffAllowed:false},{id:'rent',name:'Rent',staffAllowed:false},{id:'utilities',name:'Utilities',staffAllowed:false},SUPPLY_EXPENSE_CATEGORY] as const;

export function dsrExpenses(expenses:Expense[]){return expenses.filter(expense=>expense.origin==='dsr');}
