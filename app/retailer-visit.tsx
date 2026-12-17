'use client';
import {enqueue} from '@/lib/approval-writes';
import {useEffect,useRef,useState} from 'react';
import {ArrowLeft,Plus,Wallet,X} from 'lucide-react';
import {doc,collection} from '@/lib/firestore';
import {db} from '@/lib/firebase';
import {hasAdminPermissions,accountStorageKey} from '@/lib/account-access';
import {recorderName,referenceFields} from '@/lib/document-numbers';
import {parseAmount,today,type Entry,type Retailer} from '@/lib/ledger';
import {paymentAccountId,type PaymentAccountId} from '@/lib/cash-accounts';
import {makeTradeLine,type TradeLine} from '@/lib/stock-trade';
import {saveStockSale,type BalanceContext} from '@/lib/trade-writes';
import {createPendingVisit} from '@/lib/visit-writes';
import {visitRecoveryId} from '@/lib/retailer-visit';
import {useKeyboardViewport} from '@/lib/use-keyboard-viewport';
import {useAccount} from './auth-gate';
import {saleTotal,parseDiscount} from '@/lib/sale-discount';
import {splitAmounts,splitRecoveryId,validSplitDraft,emptyRecoverySplit,type RecoverySplit} from '@/lib/recovery-split';
import EntryWizard from './entry-wizard';
import {cashAccountName} from '@/lib/cash-accounts';
import {useDuplicateTransaction} from './use-duplicate-transaction';
import {usePreparedNumber} from './use-prepared-number';
type Draft={splitRecovery?:RecoverySplit;discount?:string;id:string;createdAt:string;amount:string;date:string;recoveryPayment:PaymentAccountId|'';salePayment:PaymentAccountId|'';saleType:'sale'|'cash-sale';items:TradeLine[]};
function load(key:string):Draft|null{try{const d=JSON.parse(localStorage.getItem(key)??'null');if(!d||(d.splitRecovery!==undefined&&!validSplitDraft(d.splitRecovery))||!/^[A-Za-z0-9_-]{1,100}$/.test(d.id)||typeof d.createdAt!=='string'||(d.discount!==undefined&&typeof d.discount!=='string')||typeof d.amount!=='string'||typeof d.date!=='string'||!['sale','cash-sale'].includes(d.saleType)||d.recoveryPayment!==''&&!paymentAccountId(d.recoveryPayment)||d.salePayment!==''&&!paymentAccountId(d.salePayment)||!Array.isArray(d.items)||d.items.length>8)return null;return {...d,items:d.items.map(makeTradeLine)};}catch{return null;}}
export default function RetailerVisit({recentEntries,retailer,balance,context,ready,onClose,onSaved,onFailed}:{recentEntries:Entry[];retailer:Retailer;balance:number;context:BalanceContext;ready:boolean;onClose:()=>void;onSaved:(sale:Entry,recovery:Entry,online?:Entry)=>void;onFailed:(ids:string[],message:string)=>void}){
 const {profile,scope}=useAccount(),viewport=useKeyboardViewport(),key=accountStorageKey(scope,'visit-draft-v1:'+retailer.id);
 const [draft,setDraft]=useState<Draft>(()=>load(key)??{id:doc(collection(db,'entries')).id,createdAt:new Date().toISOString(),amount:'',date:today(),recoveryPayment:'cash',salePayment:'cash',saleType:'sale',items:[]});
 const [step,setStep]=useState<'recovery'|'choice'|'sale'>('choice'),[busy,setBusy]=useState(false),[error,setError]=useState(''),[draftSaved,setDraftSaved]=useState(true),inFlight=useRef(false);
 const duplicate=useDuplicateTransaction(scope,recentEntries),saleNumber=usePreparedNumber(profile.uid,scope,draft.id,draft.saleType,recorderName(profile),profile.role!=='accountant'),recoveryNumber=usePreparedNumber(profile.uid,scope,visitRecoveryId(draft.id),'recovery',recorderName(profile),profile.role!=='accountant'),onlineNumber=usePreparedNumber(profile.uid,scope,splitRecoveryId(visitRecoveryId(draft.id)),'recovery',recorderName(profile),profile.role!=='accountant'&&!!draft.splitRecovery?.enabled);
 const set=<K extends keyof Draft>(field:K,value:Draft[K])=>setDraft(d=>({...d,[field]:value}));
 useEffect(()=>{try{localStorage.setItem(key,JSON.stringify(draft));setDraftSaved(true);}catch{setDraftSaved(false);}},[key,draft]);
 function restore(){try{const current=load(key);if(!current||current.id===draft.id)localStorage.setItem(key,JSON.stringify(draft));}catch{}}
 async function save(event:React.FormEvent){event.preventDefault();if(inFlight.current)return;inFlight.current=true;setBusy(true);setError('');try{
  const amount=parseAmount(draft.amount),discountPaisa=parseDiscount(draft.discount??''),bill=saleTotal(draft.items,discountPaisa);if(!paymentAccountId(draft.recoveryPayment)||draft.saleType==='cash-sale'&&!paymentAccountId(draft.salePayment))throw Error('Choose the receiving account.');
  if(draft.date<retailer.asOf||draft.date<'2026-11-28'||draft.date>today())throw Error('Choose a valid entry date.');
  if(hasAdminPermissions(profile.role)&&(!navigator.onLine||!ready))throw Error('Connect and wait for ledger sync before posting this visit.');
  const recoveryId=visitRecoveryId(draft.id),saleReference=(profile.role==='accountant'?{}:referenceFields(await saleNumber())),recoveryReference=(profile.role==='accountant'?{}:referenceFields(await recoveryNumber()));
  const common={...(!hasAdminPermissions(profile.role)?{cashCustody:'staff' as const}:{}),retailerId:retailer.id,date:draft.date,createdAt:draft.createdAt,note:'',dueDate:'',createdBy:profile.uid,createdName:recorderName(profile),createdRole:profile.role,status:hasAdminPermissions(profile.role)?'approved' as const:'pending' as const};
  const parts=draft.splitRecovery?.enabled?splitAmounts(amount,draft.splitRecovery):null;
  const recovery:Entry={...common,...recoveryReference,id:recoveryId,type:'recovery',amount:parts?.cash??amount,paymentAccount:parts?'cash':draft.recoveryPayment,customerBalanceBefore:balance,customerBalanceAfter:balance-(parts?.cash??amount)};
  const online:Entry|undefined=parts?{...common,...(profile.role==='accountant'?{}:referenceFields(await onlineNumber())),id:splitRecoveryId(recoveryId),type:'recovery',amount:parts.online,paymentAccount:parts.account,customerBalanceBefore:balance-parts.cash,customerBalanceAfter:balance-amount}:undefined;
  const sale:Entry={...common,...saleReference,id:draft.id,type:draft.saleType,items:draft.items,amount:bill,discountPaisa,customerBalanceBefore:balance-amount,customerBalanceAfter:balance-amount+(draft.saleType==='sale'?bill:0),...(draft.saleType==='cash-sale'?{paymentAccount:draft.salePayment as PaymentAccountId}:{})};
  if(!await duplicate.check([sale,recovery,...(online?[online]:[])])){inFlight.current=false;setBusy(false);return;}
  if(profile.role==='accountant'){await enqueue(db,profile.uid,{kind:'ledger',rows:online?[sale,recovery,online]:[sale,recovery]});try{localStorage.removeItem(key);}catch{}onClose();return;}else if(hasAdminPermissions(profile.role))await saveStockSale(db,profile.uid,sale,null,context,recovery,online);
  else void createPendingVisit(db,profile.uid,profile.role,sale,recovery,online).catch(reason=>{duplicate.rollback();restore();onFailed([sale.id,recovery.id,...(online?[online.id]:[])],reason instanceof Error?reason.message:'Visit failed to sync.');});
  try{localStorage.removeItem(key);}catch{}onSaved(sale,recovery,online);
 }catch(reason){duplicate.rollback();inFlight.current=false;setBusy(false);setError(reason instanceof Error?reason.message:'Could not save this visit.');}}
 const shared={editing:false,name:retailer.name,date:draft.date,minDate:retailer.asOf>'2026-11-28'?retailer.asOf:'2026-11-28',setDate:(value:string)=>set('date',value),pending:!hasAdminPermissions(profile.role),busy,error,draftWarning:!draftSaved};
 let bill=0;try{bill=saleTotal(draft.items,parseDiscount(draft.discount??''));}catch{}
 if(step==='recovery')return <EntryWizard confirmation={duplicate.dialog} splitRecovery={draft.splitRecovery??emptyRecoverySplit()} setSplitRecovery={v=>set('splitRecovery',v)} key="recovery" {...shared} skipDate action="recovery" stockSale={false} balance={balance+(draft.saleType==='sale'?bill:0)} amount={draft.amount} setAmount={v=>set('amount',v)} items={[]} setItems={()=>{}} payment={draft.recoveryPayment} setPayment={v=>{if(v!=='personal-wallet')set('recoveryPayment',v);}} legacyReceipt={false} submitLabel="Save sale + recovery" sale={{amount:bill,type:draft.saleType,label:draft.saleType==='sale'?'Credit sale':'Cash sale',items:draft.items,discount:Math.round((Number(draft.discount)||0)*100),previousBalance:balance,...(draft.saleType==='cash-sale'?{payment:cashAccountName(draft.salePayment)}:{})}} onSale={()=>setStep('sale')} onBack={()=>setStep('sale')} onClose={onClose} onSubmit={save}/>;
 if(step==='choice')return <div className="form-backdrop entry-wizard-backdrop" style={viewport?{height:viewport.height,top:viewport.top,bottom:'auto'}:undefined}><section className="entry-wizard visit-sale-choice" role="dialog" aria-modal="true" aria-label="Sale and recovery"><header className="wizard-heading"><button className="icon-button" aria-label="Close sale and recovery" onClick={onClose}><ArrowLeft/></button><div><span>Sale + Recovery</span><strong>{retailer.name}</strong></div><button className="icon-button" aria-label="Close visit" onClick={onClose}><X/></button></header><div className="wizard-body"><div className="wizard-step-title"><h2>Which sale?</h2></div><div className="wizard-choice-grid"><button className="wizard-choice" onClick={()=>{set('saleType','sale');setStep('sale');}}><span className="choice-icon"><Plus size={34}/></span><strong>Credit Sale</strong></button><button className="wizard-choice" onClick={()=>{set('saleType','cash-sale');setStep('sale');}}><span className="choice-icon"><Wallet size={34}/></span><strong>Cash Sale</strong></button></div></div></section></div>;
 return <EntryWizard discount={draft.discount??''} setDiscount={v=>set('discount',v)} key="sale" {...shared} action={draft.saleType} stockSale balance={balance} amount="" setAmount={()=>{}} items={draft.items} setItems={v=>set('items',v)} payment={draft.salePayment} setPayment={v=>{if(v!=='personal-wallet')set('salePayment',v);}} legacyReceipt={false} submitLabel="Continue to recovery" onBack={()=>setStep('choice')} onClose={onClose} onSubmit={event=>{event.preventDefault();try{saleTotal(draft.items,parseDiscount(draft.discount??''));if(draft.saleType==='cash-sale'&&!paymentAccountId(draft.salePayment))throw Error('Choose the sale payment account.');setError('');setStep('recovery');}catch(reason){setError((reason as Error).message);}}}/>;
}
