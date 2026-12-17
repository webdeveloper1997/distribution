// Regenerate the isolated rule copy from the production rules above the marker.
// The business validations remain identical; every test allow also checks the
// real admin, owner and active run. Never hand-edit the generated section.
import {readFile,writeFile} from 'node:fs/promises';
const file=new URL('../firestore.rules',import.meta.url),marker='  // BEGIN GENERATED TEST WORKSPACE RULES';
const text=await readFile(file,'utf8'),base=text.includes(marker)?text.slice(0,text.indexOf(marker))+' }\n}\n':text;
const body=base.slice(base.indexOf('  // Scoped document references.'),base.lastIndexOf(' }\n}'));
// These helpers depend only on their arguments. Inherit the outer definitions
// instead of compiling identical validators twice; all path/auth helpers stay
// scoped to the isolated run. Guard against accidentally sharing DB-dependent code.
const shared=['nameText','optionalLongText','staffNameText','optionalNameText','shortOptionalText','categoryNameText','shortDocumentKey','workspaceKey','optionalISODate','walletBankReference','pendingWalletSource','walletCompanyAccount','walletRecoverySource','walletDepositMatches','isoBusinessDate','walletRecoveryFields','creditReviewStamp','transferSplit','operationMarked','contactFields','analyticsFields','vendorOpeningMatch','vendorOffsetFields','vendorBalanceRecord','expenseMovementRecord','vendorMovementRecord','openingTransferFields','assetValue','assetChange','saleDeposit','creditMonthDays','nextCreditMonth','validCreditDue','approvalCreate','approvalReview','handoverMovementFields','dsrCloseFields','dsrCloserProfile','dsrRequestCreated','transferChangeFields','transferWalletFields','transferCashFields','transferCashRecordFields','transferEventFields','transferBase','transferUpdateFields','transferReserved','transferStaffValue','transferCashValue','transferLegNeeded','vendorAdjustmentFields','partyLinkFields','offsetWithin','offsetLeg','entryStaffFields','visitStaffFields','expenseDeltaFields','handoverDeltaFields','entryCashFields','visitCashFields','vendorCashFields','financeCashFields','cashAccountFields','expenseCategoryFields','routeCatalogFields','tagCreationFields','tagUpdateFields','inventoryCategoryFields','inventoryBrandFields','mergedRetailerFields','mergeSourceFields','retailerMasterFields','vendorMetadataFields','numberCounterFields','splitVisitFields','numberClaimFields','numberRangeFields','returnDetailFields','returnCreationFields','returnSourceFields','returnReviewFields','inventoryCorrectionFields','pendingStockEntryFields','receiptState','returnFields','handoverFields','inventoryMovementFields','manualAccountFields','inventoryOperationFields','customerOpeningFields','customerOpeningChange','vendorOpeningEntryFields','vendorTransactionFields','expenseCreationFields','expenseCorrectionFields','expenseReviewFields','settlementReportFields','printParentFields','printFields','approvedProfile','validContact','validContacts','validTagIds','legacyEntryRevision','entryRevision','validSaleDiscount','cashId','receiptAccount','validPayment','receiptValue','staffCash','staffValue','expenseValue','expenseRevision','expenseFieldsBase','inventoryName','inventoryView','shortReference','inventoryFieldsBase','ledgerEntryFields','financeMoney','financeFields','financeEntryFields','financeInitial','financeSettlement','financeDetails','tradeFieldsBase','commercialStockFields','vendorOpeningFields','financeMovementFields','legacyCorrectionFields','legacyCreationFields','retailerIdentityFields','retailerOpeningFields','structuredCorrectionFields','cashNumericFields','directCashFields','movementDeltaFields'];
function functionSource(name){
 const start=body.indexOf('  function '+name+'(');if(start<0)throw Error('Missing shared validator: '+name);
 let quote='',escaped=false,lineComment=false,blockComment=false,depth=0;
 for(let i=body.indexOf('{',start);i<body.length;i++){
  const ch=body[i],next=body[i+1];
  if(lineComment){if(ch==='\n')lineComment=false;continue;}
  if(blockComment){if(ch==='*'&&next==='/'){blockComment=false;i++;}continue;}
  if(quote){if(escaped)escaped=false;else if(ch==='\\')escaped=true;else if(ch===quote)quote='';continue;}
  if(ch==='/'&&next==='/'){lineComment=true;i++;continue;}if(ch==='/'&&next==='*'){blockComment=true;i++;continue;}
  if(ch==="'"||ch==='"'){quote=ch;continue;}if(ch==='{')depth++;else if(ch==='}'&&--depth===0)return body.slice(start,i+1)+(body[i+1]==='\n'?'\n':'');
 }
 throw Error('Unclosed shared validator: '+name);
}
let scopedBody=body;
for(const name of shared){
 const source=functionSource(name);
 if(/\/databases|\b(?:request|resource)\.|\b(?:getAfter|exists)\(|(?<!\.)\bget\(/.test(source))throw Error('Shared test validator must be argument-only: '+name);
 const calls=[...source.matchAll(/(?<![.\w])([A-Za-z_]\w*)\s*\(/g)].map(m=>m[1]);
 if(calls.some(call=>!shared.includes(call)&&!['return','if','string','int'].includes(call)))throw Error('Shared test validator calls a scoped helper: '+name);
 scopedBody=scopedBody.replace(source,'');
}
const simpleReadGuards=new Map([
 ['member(false)','testMember()'],['administrator()','testAdministrator()'],['accountActivityOwner()','testAccountOwner()']
]);
function withRunGuard(condition){
 if(simpleReadGuards.has(condition))return simpleReadGuards.get(condition);
 const prefix=[...simpleReadGuards].find(([guard])=>condition.startsWith(guard+' && ')&&!condition.includes('||'));
 if(prefix)return prefix[1]+' && '+condition.slice(prefix[0].length+4);
 return `testChecked(${condition})`;
}
// Only inside the isolated run can a role preview act as its seeded handover recipient.
scopedBody=scopedBody
 .replace("data.recipientId == request.auth.uid);","testTransferRecipient(data.recipientId));")
 .replace("return transferChangeFields(before,next,request.auth.uid,currentProfile().role,currentRecorderName(),request.time)",
  "let sample=testRecipientChange(before,next);\n   return transferChangeFields(before,next,sample?before.recipientId:request.auth.uid,currentProfile().role,sample?before.recipientName:currentRecorderName(),request.time)")
 .replace("member(false) && resource.data.recipientId == request.auth.uid","member(false) && testTransferRecipient(resource.data.recipientId)")
 .replace("allow read: if member(false) && (administrator() || request.auth.uid == uid);","allow read: if member(false) && (administrator() || testTransferRecipient(uid));");
const scoped=scopedBody.replaceAll('/databases/$(database)/documents/','/databases/$(database)/documents/testWorkspaces/$(owner)/runs/$(run)/').replace(/allow ([\w,\s]+): if ([\s\S]*?);/g,(_whole,actions,condition)=>`allow ${actions}: if ${withRunGuard(condition)};`);
const generated=`${marker}
  function testOwner(owner) {
   let profile=get(/databases/$(database)/documents/users/$(request.auth.uid)).data;
   return request.auth != null && request.auth.uid == owner && profile.active == true && profile.role == 'admin';
  }
  match /testWorkspaces/{owner} {
   allow get: if testOwner(owner);
   allow list, delete: if false;
   allow create: if testOwner(owner) && request.resource.data.keys().hasOnly(['run','ready'])
    && request.resource.data.run is string && request.resource.data.run.matches('^[A-Za-z0-9_-]{20,80}$') && request.resource.data.ready == false;
   allow update: if testOwner(owner) && request.resource.data.keys().hasOnly(['run','ready'])
    && request.resource.data.run is string && request.resource.data.run.matches('^[A-Za-z0-9_-]{20,80}$')
    && ((request.resource.data.run != resource.data.run && request.resource.data.ready == false)
     || (request.resource.data.run == resource.data.run && resource.data.ready == false && request.resource.data.ready == true));
   match /runs/{run} {
    function testRunActive() {
     return testOwner(owner) && get(/databases/$(database)/documents/testWorkspaces/$(owner)).data.run == run;
    }
    function testTransferRecipient(uid) {
     return uid == request.auth.uid || (uid == 'test-tajammul' && currentProfile().role == 'salesman')
      || (uid == 'test-imran' && currentProfile().role == 'accountant');
    }
    function testRecipientChange(before,next) {
     return next.status == 'received' && before.recipientId != request.auth.uid && testTransferRecipient(before.recipientId);
    }
    function testChecked(allowed) { return allowed && testRunActive(); }
    function testMember() { return member(false) && testRunActive(); }
    function testAdministrator() { return administrator() && testRunActive(); }
    function testAccountOwner() { return accountActivityOwner() && testRunActive(); }
    match /{table}/{id} {
     // Only initial fixtures bypass business validators. Completed runs use the
     // same financial rules as production. Old generations accept no writes.
     allow read: if get(/databases/$(database)/documents/testWorkspaces/$(owner)).data.run != run && testOwner(owner);
     allow create, update: if get(/databases/$(database)/documents/testWorkspaces/$(owner)).data.ready == false && testRunActive();
     allow delete: if get(/databases/$(database)/documents/testWorkspaces/$(owner)).data.run != run && testOwner(owner);
    }
    match /staffDirectory/{uid} {
     allow update: if testRunActive() && uid == request.auth.uid
      && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['role','name'])
      && request.resource.data.role in ['admin','accountant','salesman','zic-salesperson']
      && request.resource.data.name in ['Test Admin','Test Accountant','Test Salesperson'];
    }
    match /users/{uid} {
     allow update: if testRunActive() && uid == request.auth.uid
      && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['role','name'])
      && request.resource.data.role in ['admin','accountant','salesman','zic-salesperson']
      && request.resource.data.name in ['Test Admin','Test Accountant','Test Salesperson'];
    }
${scoped}
   }
  }
  // END GENERATED TEST WORKSPACE RULES
`;
const output=base.slice(0,base.lastIndexOf(' }\n}'))+generated+' }\n}\n';
if(process.argv.includes('--check')){if(text!==output)throw Error('Run node scripts/test-workspace-rules.mjs to refresh test workspace rules.');}
else await writeFile(file,output);
