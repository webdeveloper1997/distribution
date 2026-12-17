import {test,after} from 'node:test';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const require=createRequire(import.meta.url);
const directory=await mkdtemp(join(tmpdir(),'retailer-tag-layout-'));after(()=>rm(directory,{recursive:true,force:true}));
await build({stdin:{contents:"export {default as Home} from './app/page'; export {default as TransactionReceipt} from './app/transaction-receipt'; export {ExpensePanel} from './app/expenses'; export {default as StaffCashBalances} from './app/staff-cash-balances'; export {default as OnlineReceiptDetails} from './app/dsr-online-receipts'; export {default as DSROnlineSummary} from './app/dsr-online-summary'; export {PurchaseBalancePreview} from './app/vendors'; export {CustomerDetails,NewCustomer} from './app/customers';",resolveDir:process.cwd(),loader:'tsx'},bundle:true,platform:'node',format:'esm',jsx:'automatic',outfile:join(directory,'page.mjs'),plugins:[{name:'isolated-page',setup(b){
 b.onResolve({filter:/^(?:react(?:-dom)?(?:\/.*)?|lucide-react)$/},args=>({path:require.resolve(args.path),external:true}));
 b.onResolve({filter:/^\.\/test-workspace$/},()=>({path:'test-gate',namespace:'test-gate'}));
 b.onLoad({filter:/.*/,namespace:'test-gate'},()=>({loader:'jsx',contents:'export default function TestWorkspaceGate({children}){return children;}'}));
 b.onResolve({filter:/auth-gate$/},()=>({path:'auth',namespace:'fixture'}));
 b.onResolve({filter:/app-navigation$/},()=>({path:'navigation',namespace:'fixture'}));
 b.onResolve({filter:/use-financing$/},()=>({path:'financing',namespace:'fixture'}));
 b.onResolve({filter:/use-ledger$/},()=>({path:'ledger',namespace:'fixture'}));
 b.onResolve({filter:/use-staff-cash-balances$/},()=>({path:'cashBalances',namespace:'fixture'}));
 b.onResolve({filter:/use-staff-directory$/},()=>({path:'staff',namespace:'fixture'}));
 b.onResolve({filter:/use-route-management$/},()=>({path:'routes',namespace:'fixture'}));
 b.onResolve({filter:/use-inventory$/},()=>({path:'inventory',namespace:'fixture'}));
 b.onResolve({filter:/use-retailer-tags$/},()=>({path:'tags',namespace:'fixture'}));
 b.onResolve({filter:/^(firebase\/firestore|@\/lib\/firebase|\.\/firebase)$/},()=>({path:resolve('tests/firestore-double.ts')}));
 b.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({resolveDir:process.cwd(),loader:'jsx',contents:path==='financing'?`export function useFinancing(){return {accounts:[],loaded:true,ready:true,error:'',retry:()=>{}};}`:path==='cashBalances'?`export function useStaffCashBalances(){return globalThis.__tagLayout.cashBalances??{wallets:[],expenses:[],loaded:true,ready:true,error:'',retry:()=>{}};}`:path==='auth'?`export default function AuthGate({children}){return children;}export function AccountMenu(){return null;}export function useAccount(){return {profile:{role:globalThis.__tagLayout.role,uid:'fixture-user',name:'Fixture User'},scope:'fixture',offline:false};}`:path==='navigation'?`export const homeScreen={tab:'retailers',selected:null,action:null,editing:null,addingRetailer:false,filters:false,dsrView:'list'};export function AppNavigation({children}){return children;}export function useAppNavigation(){return {screen:{...homeScreen,...globalThis.__tagLayout.screen},navigate:()=>{},back:()=>{},dismiss:()=>{},goBack:()=>{}};}`:path==='staff'?`export function useStaffDirectory(){return [{uid:'fixture-user',name:'Tajammul',role:'salesman'},{uid:'hassan-user',name:'Hassan',role:'zic-salesperson'},{uid:'tariq-user',name:'Tariq',role:'salesman'}];}`:path==='inventory'?`export function useInventory(){return {products:[],brands:[],categories:[],loaded:true,saved:false,error:'',retry:()=>{}};}`:path==='routes'?`import {defaultRouteCatalog} from '${resolve('lib/route-management.ts')}'; export function useRouteManagement(){return {catalog:defaultRouteCatalog(),loaded:true,error:'',retry:()=>{},save:async()=>{}};}`:path==='ledger'?`export function useLedger(){const s=globalThis.__tagLayout;return {retailers:[s.retailer],entries:s.entries,loaded:true,status:'All changes synced',error:'',setError:()=>{},retrySync:()=>{}};}`:`export function useRetailerTags(){const s=globalThis.__tagLayout;return {tags:s.tags,loaded:true,error:s.error,retry:()=>{}};}`}));
}}]});
const {Home,TransactionReceipt,ExpensePanel,StaffCashBalances,OnlineReceiptDetails,DSROnlineSummary,PurchaseBalancePreview,CustomerDetails,NewCustomer}=await import(join(directory,'page.mjs'));
function render(role,screen={},error=''){
 const tags=Array.from({length:20},(_,i)=>({id:'tag-'+i,name:'LayoutLabel'+i}));
 globalThis.__tagLayout={role,screen,error,tags,retailer:{id:'shop',name:'Fixture shop',area:'',phone:'',location:'',asOf:'2026-10-20',opening:[10000,0,0,0],tagIds:tags.map(tag=>tag.id)},entries:Array.from({length:5},(_,i)=>({id:'entry-'+i,retailerId:'shop',type:i===0?'sale':'recovery',amount:100,note:'Receipt '+i,date:new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Karachi'}),createdAt:'2026-11-27T10:00:00Z',dueDate:'',status:'pending',createdBy:'fixture-user',createdRole:'salesman'}))};
 return renderToStaticMarkup(React.createElement(Home));
}
test('retailer cards and account ledgers contain compact tag controls, never expanded tag rows or load errors',()=>{
 for(const role of ['admin','salesman','zic-salesperson']){const html=render(role,{selected:'shop'},'Tags unavailable.');assert.doesNotMatch(html,/LayoutLabel|retailer-tag-badges|retailer-tag-section|tag-assignment|Tags unavailable|Sheet row|imported from sheet/);assert.match(html,/compact-tag-count/);assert.match(html,new RegExp(`aria-label="${role==='admin'?'Edit':'View'} retailer tags"`));assert.equal((html.match(/class="activity-item /g)||[]).length,5);}
});
test('retailer filter controls are contained in the separate filter dialog',()=>{const html=render('salesman',{filters:true});assert.match(html,/role="dialog" aria-modal="true" aria-labelledby="retailer-filter-title"/);assert.match(html,/Months without transactions/);assert.match(html,/Apply filters/);assert.doesNotMatch(render('salesman',{}),/Months without transactions/);});
test('tag names and retry notices are confined to separate dialogs for assignment, viewing and filtering',()=>{
 for(const [role,screen] of [['admin',{selected:'shop',taggingRetailer:true}],['salesman',{selected:'shop',taggingRetailer:true}]]){const html=render(role,screen,'Tags unavailable.');const [ledger,popup]=html.split('class="tag-dialog-backdrop"');assert.ok(popup);assert.doesNotMatch(ledger,/LayoutLabel|Tags unavailable/);assert.match(popup,/LayoutLabel0/);assert.match(popup,/Tags unavailable/);assert.equal((html.match(/Tags unavailable/g)||[]).length,1);if(role==='salesman'&&screen.taggingRetailer)assert.doesNotMatch(popup,/>Save tags</);}
});
test('tag filtering keeps labels and retry notices inside the retailer filter sheet',()=>{
 const loaded=render('salesman',{filters:true});
 assert.doesNotMatch(loaded.split('class="retailer-filter-backdrop"')[0],/LayoutLabel/);
 assert.match(loaded.split('class="retailer-filter-backdrop"')[1],/LayoutLabel0/);
 const unavailable=render('salesman',{filters:true},'Tags unavailable.');
 assert.match(unavailable.split('class="retailer-filter-backdrop"')[1],/Tags unavailable/);
 assert.doesNotMatch(render('salesman',{},'Tags unavailable.'),/Tags unavailable/);
});
test('contact editing uses only the canonical area dropdown',()=>{const html=render('admin',{selected:'shop',action:'contact'});assert.match(html,/<label>Area<select/);assert.match(html,/>Ali Pur<\/option>/);assert.doesNotMatch(html,/placeholder="e\.g\. Alipur"|<label>Area<input/);});
test('route management is an admin section, not a salesman screen',()=>{const admin=render('admin',{adminSection:'route-management'});assert.match(admin,/<h1>Route Management/);assert.match(admin,/Add route/);const salesman=render('salesman',{adminSection:'route-management'});assert.doesNotMatch(salesman,/Add route|<h1>Route Management/);});

test('creator names remain on ledger entries while DSR opens at its date-first step',()=>{const account=render('admin',{selected:'shop'});assert.match(account,/By Tajammul/);assert.doesNotMatch(account,/Submitted by Salesman/);const review=render('admin',{tab:'verifications'});assert.match(review,/Choose date/);assert.match(review,/Step 1 of 4/);assert.doesNotMatch(review,/dsr-entry-card/);assert.doesNotMatch(review,/Submitted by Salesman/);});
test('ZIC salesperson sees pending verification notices and retailer creation without adjustment controls',()=>{const html=render('zic-salesperson',{selected:'shop',action:'sale'});assert.match(html,/Step 1 of/);assert.match(html,/New retailer/);assert.doesNotMatch(html,/aria-label="Adjust balance"|Open admin menu/);});

test('account activity lists named staff only in the admin section',()=>{const admin=render('admin',{adminSection:'account-activity'});assert.match(admin,/<h1>Account activity/);assert.match(admin,/Tajammul/);assert.match(admin,/Hassan/);assert.match(admin,/Tariq/);assert.match(admin,/Last online/);for(const role of ['salesman','zic-salesperson'])assert.doesNotMatch(render(role,{adminSection:'account-activity'}),/<h1>Account activity|Last confirmed app connection/);});

test('member menu exposes inventory while keeping all management sections admin-only',()=>{for(const role of ['salesman','zic-salesperson']){const menu=render(role,{adminMenuOpen:true});assert.match(menu,/Open menu/);assert.match(menu,/>Inventory</);assert.match(menu,/>Expenses</);assert.doesNotMatch(menu,/Manage tags|Cash and accounts|Account activity|Route Management|Profit &amp; Loss|>Vendors</);const inventory=render(role,{adminSection:'inventory'});assert.match(inventory,/<h1>Inventory/);assert.match(inventory,/Read-only/);assert.doesNotMatch(inventory,/Brands &amp; categories/);}});

test('only admins see the separate accountant approval menu',()=>{
 assert.match(render('admin',{adminMenuOpen:true}),/Transaction approvals/);
 for(const role of ['accountant','salesman','zic-salesperson']){
  assert.doesNotMatch(render(role,{adminMenuOpen:true}),/Transaction approvals/);
  assert.doesNotMatch(render(role,{adminSection:'approvals'}),/Accountant submissions|Recently reviewed/);
 }
});
test('accountant sees management and verification but never staff online activity',()=>{const menu=render('accountant',{adminMenuOpen:true});for(const label of ['Cash handovers','Cash and accounts','Settings','Vendors','Inventory'])assert.match(menu,new RegExp(label));assert.doesNotMatch(menu,/>Account activity<|>Test workspace<|Transaction approvals/);assert.doesNotMatch(render('accountant',{adminSection:'approvals'}),/Accountant submissions|Recently reviewed/);assert.doesNotMatch(render('accountant',{adminSection:'account-activity'}),/Last confirmed app connection|<h1>Account activity/);const retailer=render('accountant',{selected:'shop'});assert.match(retailer,/aria-label="More account actions"/);assert.match(retailer,/aria-label="Adjust balance"/);assert.doesNotMatch(retailer,/>Edit contact<|> Adjustment</);assert.match(render('accountant',{tab:'dsr'}),/Daily Sales Report/);});

test('sale, recovery and combined receipts choose their document and expose image sharing and printing',()=>{
 render('salesman');const retailer={id:'shop',name:'Fixture shop',phone:''},common={retailerId:'shop',createdBy:'fixture-user',createdName:'Tajammul',createdAt:'2026-11-29T10:00:00Z',date:'2026-11-29',status:'pending',amount:2000,customerBalanceBefore:10000,note:'',dueDate:''},sale={...common,id:'visit',type:'sale',number:'INV-001000'},recovery={...common,id:'visit-recovery',type:'recovery',number:'REC-001000'};
 for(const [entry,companion,title] of [[sale,undefined,'Sale invoice'],[{...sale,type:'cash-sale'},undefined,'Sale invoice'],[recovery,undefined,'Recovery receipt'],[sale,recovery,'Sale + Recovery'],[recovery,sale,'Sale + Recovery']]){
  const html=renderToStaticMarkup(React.createElement(TransactionReceipt,{entry,companion,retailer,balance:10000,onClose:()=>{}}));assert.match(html,/receipt-actions/);assert.match(html,/Share invoice image with retailer/);assert.match(html,/Share image with anyone/);assert.match(html,/Print Customer Copy/);assert.match(html,/Print Office Copy/);assert.doesNotMatch(html,/thermal-preview|receipt-image|Browser print|Printer help|Mark as reprint/);assert.doesNotMatch(html,/Sale only|Recovery only|Combined sale|WhatsApp text|Pending internally|customer copy has no approval label|wa\.me/);
 }
});

test('only admins can set a retailer start date',()=>{
 for(const role of ["accountant","salesman","zic-salesperson"]){const html=render(role,{addingRetailer:true});assert.match(html,/Zero opening balance/);assert.doesNotMatch(html,/Retailer start date|balance-toggle/);assert.doesNotMatch(render(role,{adminMenuOpen:true}),/Contact approvals/);}assert.match(render("admin",{adminMenuOpen:true}),/Contact approvals/);
 for(const role of ['admin']){
  const html=render(role,{addingRetailer:true});
  assert.match(html,/aria-label="New retailer"/);
  assert.match(html,/<input[^>]*aria-label="Retailer start date"[^>]*required=""[^>]*type="date"/);
  assert.match(html,/You can record bills from this date/);
  assert.doesNotMatch(html,/class="new-opening"/);
  assert.equal((html.match(/aria-label="Retailer start date"/g)||[]).length,1);
 }
});

test('DSR and expense panels expose explicit verification only to managers',()=>{
 const expenses=[{id:'pending',date:'2026-11-30',createdAt:'now',createdBy:'fixture-user',createdName:'Tajammul',staffName:'Tajammul',account:'staff',categoryName:'Food',description:'Lunch fixture',amount:500,status:'pending'},{id:'approved',date:'2026-11-30',createdAt:'now',createdBy:'fixture-user',createdName:'Muhammad',account:'cash',categoryName:'Food',description:'Approved meal',amount:700,status:'approved'}],data={expenses,categories:[{id:'food',active:true}],loaded:true,ready:true,error:'',retry:()=>{}};
 for(const role of ['admin','accountant','salesman','zic-salesperson']){render(role);const html=renderToStaticMarkup(React.createElement(ExpensePanel,{date:'2026-11-30',data}));assert.match(html,/Pending verification/);if(role==='admin')assert.equal((html.match(/>Verify expense</g)||[]).length,1);else assert.doesNotMatch(html,/>Verify expense<|>Cancel</);}
});

test('staff activity excludes customers even if a broad former cache reaches the UI',()=>{
 for(const role of ['admin','accountant','salesman','zic-salesperson']){render(role,{tab:'activity'});globalThis.__tagLayout.retailer.accountType='customer';const html=renderToStaticMarkup(React.createElement(Home));const count=(html.match(/class="activity-feed-card /g)||[]).length;assert.equal(count,['admin','accountant'].includes(role)?5:0);}
});
test('only managers see all-date cash held after handovers, including confirmed and pending parts',()=>{
 for(const role of ['admin','accountant','salesman','zic-salesperson']){render(role);globalThis.__tagLayout.cashBalances={wallets:[{id:'fixture-user',balance:300000,pending:100000},{id:'hassan-user',balance:0,pending:0}],expenses:[{staffId:'fixture-user',account:'staff',status:'pending',amount:20000}],loaded:true,ready:true,error:'',retry:()=>{}};const html=renderToStaticMarkup(React.createElement(StaffCashBalances));if(['admin','accountant'].includes(role)){assert.match(html,/Cash held by staff/);assert.match(html,/Tajammul/);assert.match(html,/Hassan/);assert.match(html,/Rs 3,800/);assert.match(html,/Confirmed remainder/);assert.match(html,/Pending expenses/);}else assert.equal(html,'');}
});

test('family financing is available only to admins, including direct navigation guards',()=>{for(const role of ['admin']){assert.match(render(role,{adminMenuOpen:true}),/>Family and Friends</);assert.match(render(role,{adminSection:'family-friends'}),/Add person/);assert.match(render(role,{adminSection:'cash-accounts'}),/Albaraka financing/);}for(const role of ['accountant','salesman','zic-salesperson']){assert.doesNotMatch(render(role,{adminMenuOpen:true}),/>Family and Friends</);assert.doesNotMatch(render(role,{adminSection:'family-friends'}),/Add person/);}});

test('all five accounts expose direct money actions only to managers, with a dated reference form',()=>{for(const role of ['admin','accountant']){const html=render(role,{adminSection:'cash-accounts'});assert.equal((html.match(/Add money<\/button>/g)||[]).length,5);assert.equal((html.match(/Withdraw<\/button>/g)||[]).length,5);const form=render(role,{adminSection:'cash-accounts',cashDirect:{account:'petty-cash',kind:'withdrawal'}});assert.match(form,/aria-label="Withdraw money"/);assert.match(form,/Reference \(optional\)/);assert.match(form,/type="date"/);}for(const role of ['salesman','zic-salesperson'])assert.doesNotMatch(render(role,{adminSection:'cash-accounts'}),/cash-direct-actions/);});

test('online receipt details show retailer records, payment method, author and status without customer totals',()=>{render('admin');const directory=new Map([['shop',{id:'shop',name:'Retailer fixture'}],['customer',{id:'customer',name:'Private customer',accountType:'customer'}]]),base={retailerId:'shop',date:'2026-12-01',type:'recovery',amount:10000,paymentAccount:'muhammad-easypaisa',createdBy:'fixture-user',createdName:'Tajammul',status:'approved'};const entries=[{...base,id:'one',number:'REC-001001'},{...base,id:'two',number:'REC-001002',status:'pending'},{...base,id:'three',number:'INV-001003',type:'cash-sale'},{...base,id:'customer',retailerId:'customer',amount:990000},{...base,id:'cancelled',status:'cancelled'}];const html=renderToStaticMarkup(React.createElement(OnlineReceiptDetails,{account:'muhammad-easypaisa',entries,directory,onClose:()=>{}}));assert.match(html,/3 receipts · Rs 300/);assert.match(html,/Muhammad Easypaisa/);assert.match(html,/REC-001001/);assert.match(html,/INV-001003/);assert.match(html,/Tajammul/);assert.match(html,/Pending confirmation/);assert.doesNotMatch(html,/Private customer|9,900/);});

test('every role sees retailer DSR entries from every recorder while staff can only edit their own pending entries',()=>{for(const role of ['salesman','zic-salesperson']){render(role,{tab:'dsr'});globalThis.__tagLayout.entries.push({...globalThis.__tagLayout.entries[0],id:'other',number:'REC-OTHER',createdBy:'other-user',createdName:'Muhammad'});const html=renderToStaticMarkup(React.createElement(Home));assert.match(html,/REC-OTHER/);assert.match(html,/By Muhammad/);assert.match(html,/Entries · all staff/);assert.equal((html.match(/class="review-card /g)||[]).length,6);assert.equal((html.match(/>Edit entry</g)||[]).length,5);}});
test('DSR expense panels exclude expenses-page and legacy records while the Expenses page keeps all origins',()=>{render('admin');const expenses=[{id:'in',origin:'dsr',description:'DSR petrol',categoryName:'Petrol',createdAt:'now',amount:500,status:'approved'},{id:'out',origin:'expenses',description:'Private rent fixture',categoryName:'Rent',createdAt:'now',amount:99000,status:'pending'},{id:'old',description:'Legacy salary fixture',categoryName:'Salaries',createdAt:'now',amount:88000,status:'approved'}],data={expenses,categories:[{id:'petrol',active:true}],loaded:true,ready:true,error:'',retry:()=>{}};const dsr=renderToStaticMarkup(React.createElement(ExpensePanel,{date:'2026-12-02',data,origin:'dsr'}));assert.match(dsr,/DSR petrol/);assert.doesNotMatch(dsr,/Private rent fixture|Legacy salary fixture/);const all=renderToStaticMarkup(React.createElement(ExpensePanel,{date:'2026-12-02',data}));assert.match(all,/Private rent fixture/);assert.match(all,/Legacy salary fixture/);});

test('every role sees online receipt totals and their own collection subtotal, excluding customer/cancelled amounts',()=>{for(const role of ['admin','accountant','salesman','zic-salesperson']){render(role);const directory=new Map([['shop',{id:'shop',name:'Retailer'}],['customer',{id:'customer',accountType:'customer',name:'Private customer'}]]),base={retailerId:'shop',type:'recovery',amount:10000,paymentAccount:'albaraka-ct',status:'pending',createdBy:'fixture-user'},entries=[{...base,id:'mine'},{...base,id:'other',createdBy:'other-user',amount:25000},{...base,id:'easy',paymentAccount:'muhammad-easypaisa',amount:5000},{...base,id:'customer',retailerId:'customer',amount:999999},{...base,id:'cancelled',status:'cancelled',amount:888888}];const html=renderToStaticMarkup(React.createElement(DSROnlineSummary,{entries,directory}));assert.match(html,/Albaraka Chaudhary Traders/);assert.match(html,/Muhammad Easypaisa/);assert.match(html,/Rs 350/);assert.match(html,/Fixture User · Rs 100/);assert.match(html,/Fixture User · Rs 50/);assert.match(html,/2 receipts · All staff/);assert.doesNotMatch(html,/Private customer|9,999|8,888|Confirm<|Approve</);}});
test('salesmen have an online receipts summary directly in their DSR',()=>{for(const role of ['salesman','zic-salesperson']){const html=render(role,{tab:'dsr'});assert.match(html,/aria-label="Online receipts summary"/);assert.match(html,/Albaraka Chaudhary Traders/);assert.match(html,/Muhammad Easypaisa/);assert.doesNotMatch(html,/>Confirm<|>Verify expense</);}});

test('a transient sync for one expense does not grey out the other review controls',()=>{render('admin');const expenses=Array.from({length:3},(_,i)=>({id:'pending-'+i,date:'2026-12-02',createdAt:'now',createdBy:'fixture-user',createdName:'Tajammul',staffName:'Tajammul',account:'staff',categoryName:'Food',description:'Lunch '+i,amount:500,status:'pending'})),data={expenses,categories:[{id:'food',active:true}],loaded:true,ready:false,error:'',retry:()=>{}};const html=renderToStaticMarkup(React.createElement(ExpensePanel,{date:'2026-12-02',data}));assert.equal((html.match(/>Verify expense</g)||[]).length,3);for(const fragment of html.split('class="expense-row-actions"').slice(1))assert.doesNotMatch(fragment.split('</div>')[0],/disabled/);});

test('all roles can configure their device printer and retailers expose statement printing',()=>{for(const role of ['admin','accountant','salesman','zic-salesperson']){assert.match(render(role,{adminMenuOpen:true}),/>Settings</);assert.doesNotMatch(render(role,{adminMenuOpen:true}),/>Printer Settings</);assert.match(render(role,{adminSection:'settings'}),/>Printer Settings</);const settings=render(role,{adminSection:'printer-settings'});assert.match(settings,/Enable thermal printing/);assert.match(settings,/Test Print/);assert.match(settings,/384 dots/);assert.match(render(role,{selected:'shop'}),/aria-label="Print statement"/);}});


test('print activity is available to managers and hidden from sales staff',()=>{for(const role of ['admin','accountant']){assert.match(render(role,{adminMenuOpen:true}),/>Settings</);assert.doesNotMatch(render(role,{adminMenuOpen:true}),/>Print Activity</);assert.match(render(role,{adminSection:'settings'}),/>Print Activity</);assert.match(render(role,{adminSection:'print-activity'}),/Print requests and office-copy skips/);}for(const role of ['salesman','zic-salesperson']){assert.doesNotMatch(render(role,{adminMenuOpen:true}),/>Print Activity</);assert.doesNotMatch(render(role,{adminSection:'print-activity'}),/Print requests and office-copy skips/);}});


test('purchase preview distinguishes using an advance, excess payable and a fresh payment',()=>{const view=(amount,payment)=>renderToStaticMarkup(React.createElement(PurchaseBalancePreview,{balancePaisa:-100000,amount,payment}));const partial=view(30000,'advance');assert.match(partial,/No new cash or bank payment/);assert.match(partial,/Advance remaining/);assert.match(partial,/700/);assert.match(partial,/Advance used/);const excess=view(130000,'advance');assert.match(excess,/Payable after purchase/);assert.match(excess,/300/);const paid=view(30000,'cash');assert.match(paid,/keeps your existing advance unchanged/);assert.doesNotMatch(paid,/Advance used/);});


test('customer accounts keep opening setup behind header actions and show the recorded opening',()=>{const customer={id:'customer',accountType:'customer',name:'Customer fixture',phone:'',asOf:'2026-11-28',opening:[0,0,0,0],source:'manual'};for(const role of ['admin','accountant']){render(role);const view=renderToStaticMarkup(React.createElement(CustomerDetails,{customer,entries:[],balance:0,onClose:()=>{},onSale:()=>{},onRecovery:()=>{},onShare:()=>{},onEdit:()=>{}}));assert.match(view,/aria-label="More account actions"/);assert.doesNotMatch(view,/>Set opening balance</);const create=renderToStaticMarkup(React.createElement(NewCustomer,{onClose:()=>{},onSaved:()=>{},onError:()=>{}}));assert.match(create,/Opening balance \(optional\)/);assert.match(create,/Amount customer owes us/);}render('admin');const recorded=renderToStaticMarkup(React.createElement(CustomerDetails,{customer:{...customer,opening:[17447000,0,0,0],customerOpening:{amountPaisa:17447000,date:customer.asOf,createdName:'Muhammad'}},entries:[],balance:17447000,onClose:()=>{},onSale:()=>{},onRecovery:()=>{},onShare:()=>{},onEdit:()=>{}}));assert.doesNotMatch(recorded,/Set balance/);assert.match(recorded,/174,470/);assert.match(recorded,/Recorded by Muhammad/);});

test('Settings groups device and activity tools while preserving every role restriction',()=>{for(const role of ['admin','accountant','salesman','zic-salesperson']){const menu=render(role,{adminMenuOpen:true});assert.match(menu,/>Settings</);assert.doesNotMatch(menu,/>Account activity<|>Print Activity<|>Printer Settings<|>Route Management</);const settings=render(role,{adminSection:'settings'});assert.match(settings,/<h1>Settings/);assert.match(settings,/>Printer Settings</);if(role==='admin')assert.match(settings,/>Account activity</);else assert.doesNotMatch(settings,/>Account activity</);if(role==='admin'||role==='accountant'){assert.match(settings,/>Print Activity</);assert.match(settings,/>Route Management</);}else assert.doesNotMatch(settings,/>Print Activity<|>Route Management</);}});

test('expense day totals exclude cancellations, keep pending separate and stay compact in DSR',()=>{render('admin');const common={date:'2026-12-06',categoryId:'food',categoryName:'Food',account:'cash',description:'Fixture expense',createdAt:'now',createdBy:'fixture-user',createdName:'Muhammad',origin:'dsr'},data={expenses:[{...common,id:'a',amount:2000,status:'approved'},{...common,id:'b',amount:3000,status:'pending'},{...common,id:'c',amount:99900,status:'cancelled'}],categories:[{id:'food',name:'Food',active:true}],loaded:true,ready:true,error:'',retry:()=>{}};const html=renderToStaticMarkup(React.createElement(ExpensePanel,{date:common.date,data})),summary=html.split('class="expense-overview"')[1].split('class="expense-section-toolbar"')[0];assert.match(summary,/Total recorded/);assert.match(summary,/> 50</);assert.match(summary,/Approved/);assert.match(summary,/Pending/);assert.doesNotMatch(summary,/999/);assert.match(html,/expense-status-filters/);const compact=renderToStaticMarkup(React.createElement(ExpensePanel,{date:common.date,data,origin:'dsr'}));assert.doesNotMatch(compact,/expense-overview|Search expenses|expense-status-filters/);assert.match(compact,/Verify expense/);});

test('staff see pending details inline and only admins get the contact queue',()=>{
 for(const role of ['salesman','zic-salesperson','accountant','admin']){
  const html=render(role,{selected:'shop',action:'contact'});
  assert.match(html,/aria-label="Contact details"/);
  assert.match(html,/<label>Area<select(?![^>]*disabled)/);
  assert.match(html,/Fetch current location coordinates/);
  assert.match(html,/contact-verified">Fixture shop/);
  const state=globalThis.__tagLayout;
  state.screen={selected:'shop'};
  state.retailer.contactReview={kind:'edit',author:'Hassan',uid:'fixture-user',body:JSON.stringify({base:JSON.stringify(['Fixture shop','',[],'','']),patch:{area:'Aabpara',name:'Updated shop',contacts:[{phone:'03001234567',name:'Ali'}],location:'Main road'}})};
  const preview=renderToStaticMarkup(React.createElement(Home));
  assert.match(preview,/contact-waiting">Updated shop/);
  assert.match(preview,/tel:03001234567/);
  assert.match(preview,/contact-waiting">Main road/);
  assert.match(preview,/contact-waiting">Aabpara/);
  state.screen={adminSection:'contact-approvals'};
  const queue=renderToStaticMarkup(React.createElement(Home));
  if(role==='admin'){assert.match(queue,/Retailer update · Hassan/);assert.match(queue,/<del>Fixture shop<\/del><strong>Updated shop/);}
  else assert.doesNotMatch(queue,/Retailer update · Hassan/);
 }
});
