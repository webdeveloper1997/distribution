export type Retailer = { customerOpening?:import('./customer-opening').CustomerOpeningRecord; accountType?:'customer'; id: string; name: string; area: string; phone: string; contacts?: import('./retailer-contacts').RetailerContact[]; location: string; opening: number[]; asOf: string; tagIds?:string[]; deletedAt?:unknown; deletedBy?:string; notes?: string; balanceVerified?: boolean; source?: 'manual'|'merged'; ledgerUpdatedAt?:unknown; mergeSourceIds?:string[]; mergedAt?:unknown; mergedBy?:string; mergedInto?:string; mergedIntoAt?:unknown; mergedIntoBy?:string };
// Legacy promise entries remain readable for cache compatibility; they cannot be created or displayed.
export type Entry = { returnLockId?:string; returnInfo?:import('./sale-return').ReturnInfo; cashCustody?:'staff';cashCustodyMigratedBy?:string;cashCustodyMigratedAt?:unknown; discountPaisa?:number; createdName?:string; numberRangeId?:string; numberSequence?:number; numberDeviceId?:string; number?:string; itemsJson?:string; itemsInvalid?:boolean; customerBalanceBefore?:number; customerBalanceAfter?:number; items?:import('./stock-trade').TradeLine[]; balanceBefore?:number; balanceAfter?:number; tradeOperationId?:string; paymentAccount?:import('./cash-accounts').PaymentAccountId; createdBy?:string; createdRole?:import('./account-access').AccountRole; status?:import('./verification').ReviewStatus; reviewedBy?:string; reviewedAt?:unknown; previousNote?:string; baseNotes?:string; updatedBy?:string; id: string; retailerId: string; type: 'sale-return'|'recovery'|'sale'|'cash-sale'|'adjustment'|'note'|'note-change'|'promise'; amount: number; note: string; date: string; dueDate: string; createdAt: string; updatedAt?: string; goodsDelivered?: string; revisions?: {discountPaisa?:number;itemsJson?:string;items?:import('./stock-trade').TradeLine[];amount:number;date:string;note:string;editedAt:string;goodsDelivered?:string;paymentAccount?:import('./cash-accounts').PaymentAccountId}[] };
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date());
export const addDays = (date: string, days: number) => new Date(Date.parse(date+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
export const daysBetween = (a: string,b: string) => Math.floor((Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/86400000);
export const money = (paisa: number) => new Intl.NumberFormat('en-PK',{maximumFractionDigits:2}).format(paisa/100);
export function parseAmount(value: string) { if (!/^\d+(\.\d{1,2})?$/.test(value.trim())) throw new Error('Enter a valid amount with up to two decimal places.'); const n=Math.round(Number(value)*100); if (!Number.isSafeInteger(n)||n<=0||n>10000000000) throw new Error('Enter an amount between 0.01 and 100,000,000.'); return n; }
// Original invoice dates are unavailable. Use each bucket's lower bound so debt is never aged prematurely.
type LedgerState={lots:{amount:number;date:string}[];credit:number};
type Boundary={date:string;createdAt?:string};
function initialState(retailer:Retailer):LedgerState{
 const lots=retailer.opening.map((amount,i)=>({amount:Math.max(0,amount),date:addDays(retailer.asOf,-[1,31,61,91][i])}));
 let credit=0;
 // Negative opening buckets are unapplied credits; net them against the oldest debt.
 let openingCredit=retailer.opening.reduce((n,v)=>n+Math.max(0,-v),0);
 for(const lot of [...lots].sort((a,b)=>a.date.localeCompare(b.date))){const used=Math.min(lot.amount,openingCredit);lot.amount-=used;openingCredit-=used;}
 credit=openingCredit;
 return {lots,credit};
}
function applyEntries(state:LedgerState,entries:Entry[]){
 const {lots}=state;let {credit}=state;
 for(const e of [...entries].sort((a,b)=>a.date.localeCompare(b.date)||a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id))) {
  if(e.type==='sale'||(e.type==='adjustment'&&e.amount>0)) { const used=Math.min(credit,e.amount);credit-=used;lots.push({amount:e.amount-used,date:e.date}); }
  if((e.type==='sale-return'&&e.returnInfo?.settlement==='credit')||e.type==='recovery'||(e.type==='adjustment'&&e.amount<0)) { let left=Math.abs(e.amount);for(const lot of lots.sort((a,b)=>a.date.localeCompare(b.date))){const applied=Math.min(lot.amount,left);lot.amount-=applied;left-=applied;}credit+=left; }
 }
 return {lots,credit};
}
const within=(entry:Entry,boundary:Boundary)=>entry.date<boundary.date||(entry.date===boundary.date&&(!boundary.createdAt||entry.createdAt<=boundary.createdAt));
function mergeTime(retailer:Retailer){
 const value=retailer.mergedAt;
 if(typeof value==='string')return value;
 if(value&&typeof value==='object'&&'seconds' in value&&typeof value.seconds==='number')return new Date(value.seconds*1000+('nanoseconds' in value?Number(value.nanoseconds)/1e6:0)).toISOString();
 return retailer.asOf+'T23:59:59.999Z';
}
function before(a:Boundary,b:Boundary){return a.date<b.date||(a.date===b.date&&(a.createdAt??'~')<(b.createdAt??'~'));}
// Keep original accounts independent before their merge, then pool their unpaid
// dated lots and credits. This preserves historic FIFO calculations and permits
// old/offline entries and corrections to flow into the combined account later.
function mergedState(retailer:Retailer,byId:Map<string,Entry[]>,boundary:Boundary,directory:ReadonlyMap<string,Retailer>,visited:Set<string>):LedgerState{
 const preceding=new Set(visited);
 if(visited.has(retailer.id))throw Error('A retailer merge contains a circular or repeated account.');visited.add(retailer.id);
 const own=(byId.get(retailer.id)||[]).filter(e=>within(e,boundary));
 if(!retailer.mergeSourceIds?.length)return applyEntries(initialState(retailer),own);
 const cutoff={date:retailer.asOf,createdAt:mergeTime(retailer)};
 const effective=before(boundary,cutoff)?boundary:cutoff;
 const children=retailer.mergeSourceIds.map(id=>{const child=directory.get(id);if(!child)throw Error('Original merged account is missing: '+id);return child;});
 const parts=children.map(child=>mergedState(child,byId,effective,directory,visited));
 const state:LedgerState={lots:parts.flatMap(p=>p.lots),credit:parts.reduce((n,p)=>n+p.credit,0)};
 if(before(boundary,cutoff))return state;
 for(const lot of [...state.lots].sort((a,b)=>a.date.localeCompare(b.date))){const used=Math.min(lot.amount,state.credit);lot.amount-=used;state.credit-=used;}
 const inherited=[...visited].filter(id=>id!==retailer.id&&!preceding.has(id)).flatMap(id=>byId.get(id)||[]).filter(e=>!within(e,cutoff)&&within(e,boundary));
 return applyEntries(state,[...inherited,...own]);
}
export function ledger(retailer: Retailer, entries: Entry[], at=today(),directory?:ReadonlyMap<string,Retailer>) {
 entries=entries.filter(entry=>entry.status!=='cancelled');
 let state:LedgerState;
 if(retailer.mergeSourceIds?.length){
  if(!directory)throw Error('Merged accounts need their original retailer directory.');
  const grouped=new Map<string,Entry[]>();for(const entry of entries){const list=grouped.get(entry.retailerId)||[];list.push(entry);grouped.set(entry.retailerId,list);}
  state=mergedState(retailer,grouped,{date:at},directory,new Set());
 }else state=applyEntries(initialState(retailer),entries.filter(e=>e.retailerId===retailer.id&&e.date<=at));
 const {lots,credit}=state;
 const buckets=[0,0,0,0];for(const lot of lots){ const days=daysBetween(lot.date,at);buckets[days>90?3:days>60?2:days>30?1:0]+=lot.amount; }
 return {balance:buckets.reduce((a,b)=>a+b,0)-credit,buckets,credit};
}
export function overdue(buckets:number[], threshold:number) {return buckets.slice(threshold===90?3:threshold===60?2:1).reduce((a,b)=>a+b,0);}

// Posting snapshots and FIFO accounting use confirmed amounts; app balances
// include pending entries and carry their verification color separately.
export function confirmedLedger(retailer:Retailer,entries:Entry[],at=today(),directory?:ReadonlyMap<string,Retailer>){return ledger(retailer,entries.filter(entry=>entry.status!=='pending'),at,directory);}
