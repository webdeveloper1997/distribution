import type {AccountRole} from './account-access';
import {makeCustomer} from './customers';
import {today} from './ledger';
import {makeRetailer} from './new-retailer';
import {inventoryView,type InventoryProduct} from './inventory';
import {defaultRouteCatalog} from './route-management';
import {CASH_ACCOUNTS} from './cash-accounts';
export type TestLocation={uid:string;run:string};
export const TEST_COLLECTIONS=['walletRecoveryDeposits','fieldSales','analyticsSummaries','publishedDSR','approvalRequests','analyticsPlans','dsrDayClosures','dsrCashRequests','staffCashTransfers','staffTransferEvents','partyLinks','partyOffsets','assets','refundableDeposits','saleReturnDetails','saleReturnLocks','saleReturnCosts','printEvents','financeAccounts','financeEntries','financingImports','expenseCategories','expenses','staffCashAccounts','cashHandovers','settlementReports','users','staffDirectory','accountPresence','retailers','entries','ledgerArchives','retailerCreditReviews','settings','cashAccounts','cashMovements','retailerTags','inventoryCategories','inventoryBrands','inventoryProducts','inventoryViews','inventoryMovements','inventoryOperations','saleCosts','vendors','vendorEntries','dailySalesReports','numberCounters','numberRanges','numberClaims'] as const;
export function testPrefix({uid,run}:TestLocation){
 if(!uid||!run||uid.includes('/')||run.includes('/'))throw Error('Invalid test workspace.');
 return `testWorkspaces/${uid}/runs/${run}`;
}
export function testScope(scope:string,run:string){return `${scope}:testing:${run}`;}
export const TEST_ACCOUNT_VIEWS={
 admin:{name:'Muhammad',roleLabel:'Admin'},
 accountant:{name:'Imran',roleLabel:'Accountant'},
 salesman:{name:'Tajammul',roleLabel:'Salesperson'},
 'zic-salesperson':{name:'Hassan',roleLabel:'ZIC representative'}
} satisfies Record<AccountRole,{name:string;roleLabel:string}>;
export function testHandoverRecipient(role:string){
 return role==='salesman'?'test-tajammul':role==='accountant'?'test-imran':'';
}
export function testProfile(uid:string,role:AccountRole){return {uid,name:role==='admin'?'Test Admin':role==='accountant'?'Test Accountant':'Test Salesperson',email:'testing@example.test',active:true,role};}
export function testFixtures(uid:string){
 const profile=testProfile(uid,'admin'),date=today(),stamp=new Date().toISOString();
 const {id:retailerId,...retailer}=makeRetailer({name:'Test Retailer',area:'',phone:'',location:'',notes:'Testing only',asOf:date,opening:['1000','0','0','0']},'test-retailer',[]);
 const product:InventoryProduct={id:'test-product',name:'Test Oil 1L',brandId:'test-brand',categoryId:'test-category',kind:'fluid',volumeMl:1000,piecesPerCarton:12,quantityPieces:120,costPaisa:50000,costBasis:'piece',inventoryVerified:true,reviewNote:'Test opening inventory',source:null,version:1,lastMovementId:'test-opening',createdAt:stamp,updatedAt:stamp,createdBy:uid,updatedBy:uid};
 const {id:customerId,...customer}=makeCustomer({name:'Test Customer',phone:''},'test-customer');
 const {id:productId,...productData}=product,{id:_,...view}=inventoryView(product);
 const {uid:__,...user}=profile;
 const transferFixtures:[string,Record<string,unknown>][]=[
  ['users/test-hassan',{name:'Hassan',email:'test-hassan@example.test',role:'zic-salesperson',active:true}],
  ['staffDirectory/test-hassan',{name:'Hassan',role:'zic-salesperson',active:true}],
  ['users/test-tajammul',{name:'Tajammul',email:'test-tajammul@example.test',role:'salesman',active:true}],
  ['staffDirectory/test-tajammul',{name:'Tajammul',role:'salesman',active:true}],
  ['users/test-imran',{name:'Imran',email:'test-imran@example.test',role:'accountant',active:true}],
  ['staffDirectory/test-imran',{name:'Imran',role:'accountant',active:true}],
  ['staffCashAccounts/'+uid,{balance:100000,pending:0,handoverReserved:0}],
  ['staffCashAccounts/test-hassan',{balance:100000,pending:0,handoverReserved:20000}],
 ];
 for(const kind of ['staff','cash'] as const){
  const id='test-incoming-'+kind,eventId=id+'-0000000001',data={senderId:'test-hassan',senderName:'Hassan',recipientId:uid,recipientName:kind==='staff'?'Test Salesperson':'Test Accountant',recipientKind:kind,amount:10000,...(kind==='staff'?{walletAmount:2500}:{}),date,note:'Test handover. Switch to '+(kind==='staff'?'Salesman':'Accountant')+' view to confirm receipt.',status:'pending',version:1,createdBy:'test-hassan',createdAt:stamp,updatedBy:'test-hassan',updatedAt:stamp,lastEventId:eventId,lastActorName:'Hassan',lastReason:''};
  transferFixtures.push(['staffCashTransfers/'+id,data],['staffTransferEvents/'+eventId,{transferId:id,version:1,action:'submitted',actorId:'test-hassan',actorName:'Hassan',actorRole:'zic-salesperson',reason:'',before:{},after:data,createdAt:stamp}]);
 }

 return [
  ...transferFixtures,
  ['assets/test-asset',{name:'Test asset',worthPaisa:100000,createdBy:uid,createdAt:date}],
  ['users/'+uid,user],['staffDirectory/'+uid,user],
  ['retailers/'+retailerId,retailer],['retailers/'+customerId,customer],
  ['inventoryBrands/test-brand',{name:'Test Brand',categoryId:'test-category'}],
  ['inventoryCategories/test-category',{name:'Test Category'}],
  ['inventoryProducts/'+productId,productData],['inventoryViews/'+productId,view],
  ['vendors/test-vendor',{name:'Test Vendor',phone:'',contacts:[],balancePaisa:0,version:1,deleted:false}],
  ['retailerTags/test-tag',{name:'Test Tag',createdBy:uid,createdAt:stamp}],
  ['settings/routeManagement',{catalog:defaultRouteCatalog(),updatedBy:uid,updatedAt:stamp}],
  ...(['family','receivable','bank'] as const).flatMap(kind=>{const id='test-finance-'+kind,entryId='0000000000000-opening-'+id,amount=100000;return [
   ['financeAccounts/'+id,{group:kind==='bank'?'bank':'family',direction:kind==='receivable'?'receivable':'payable',name:'Test '+kind,kind:kind==='bank'?'murabaha':'loan',phone:'',instructions:'Testing only',reference:'TEST',issueDate:date,maturityDate:'',days:0,principalPaisa:amount,profitPaisa:0,totalDuePaisa:amount,paidPaisa:0,outstandingPaisa:amount,oldPrincipalPaisa:null,oldProfitPaisa:null,oldTotalPaisa:null,sourceJson:'',version:1,lastEntryId:entryId,createdBy:uid,createdAt:stamp,updatedBy:uid,updatedAt:stamp}],
   ['financeEntries/'+entryId,{financeId:id,kind:'opening',date,amount,account:'',balanceAfter:amount,note:'Test opening; no cash movement',createdBy:uid,createdAt:stamp}],
  ];}),
  ['settings/paymentDetails',{numbers:{}}],
  ['settings/inventoryBillingPolicy',{cutover:stamp}],
  ...CASH_ACCOUNTS.map(account=>['cashAccounts/'+account.id,{balance:account.id==='cash'?10000000:0,pending:0,openingSet:true}]),
  ['cashMovements/test-opening-cash',{kind:'opening',account:'cash',amount:10000000,date,note:'Test opening cash',createdBy:uid,createdAt:stamp}],
 ] as [string,Record<string,unknown>][];
}
