import {test} from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {accountProfile,accountAppName,accountStorageScope,accountStorageKey,authErrorMessage} from '../lib/account-access';
import {readLedgerCache,saveLedgerAccounts,readRetailerCache,saveRetailerCache,readArchiveCache,saveArchiveCache,readMemberCache,saveMemberCache} from '../lib/ledger-cache';
import {ledger,today,type Entry} from '../lib/ledger';
import type {Retailer} from '../lib/ledger';

test('only active Admin and Salesman profiles are approved',()=>{
 for(const role of ['admin','accountant','salesman','zic-salesperson'])assert.equal(accountProfile('u1',{name:'Test',email:'test@example.test',role,active:true})?.role,role);
 for(const profile of [null,{}, {name:'Test',email:'test@example.test',role:'driver',active:true},{name:'Test',email:'test@example.test',role:'admin',active:false},{name:'',email:'test@example.test',role:'admin',active:true}])assert.equal(accountProfile('u1',profile),null);
});
test('same email reuses its SDK cache but different users and environments do not',()=>{
 assert.equal(accountAppName('demo-recovery',' Admin@Example.Test '),accountAppName('demo-recovery','admin@example.test'));
 assert.notEqual(accountAppName('demo-recovery','admin@example.test'),accountAppName('demo-recovery','salesman@example.test'));
 assert.notEqual(accountAppName('demo-recovery','admin@example.test'),accountAppName('live','admin@example.test'));
 assert.throws(()=>accountStorageScope('demo-recovery',''));
 assert.notEqual(accountStorageKey('demo:admin','dsr-draft-v1'),accountStorageKey('demo:salesman','dsr-draft-v1'));
});
test('durable ledger, directory, archives and approved profiles are isolated per user',async()=>{
 const admin='test-project:admin',salesman='test-project:salesman';
 assert.equal(await readLedgerCache(admin),null);assert.equal(await readLedgerCache(salesman),null);
 const retailer:Retailer={id:'r1',name:'Shop',area:'Aabpara',phone:'',location:'',opening:[100,0,0,0],asOf:'2026-11-25'};
 await saveLedgerAccounts(admin,[{id:'r1',version:'legacy',entries:[]}],true);
 await saveRetailerCache(admin,[retailer]);await saveArchiveCache(admin,'archive',[{id:'a1'}]);
 const profile=accountProfile('admin',{name:'Admin',email:'admin@example.test',role:'admin',active:true})!;await saveMemberCache(admin,profile);
 assert.equal((await readLedgerCache(admin))?.length,1);assert.equal((await readRetailerCache(admin))?.[0].name,'Shop');assert.deepEqual(await readArchiveCache(admin,'archive'),[{id:'a1'}]);assert.equal((await readMemberCache(admin))?.uid,'admin');
 assert.equal(await readLedgerCache(salesman),null);assert.equal(await readRetailerCache(salesman),undefined);assert.equal(await readArchiveCache(salesman,'archive'),undefined);assert.equal(await readMemberCache(salesman),undefined);
 await saveMemberCache(admin,null);assert.equal(await readMemberCache(admin),undefined);assert.equal((await readLedgerCache(admin))?.length,1);
});
test('partial account saves cannot mark a cold cache complete',async()=>{
 const scope='partial-project:admin';await saveLedgerAccounts(scope,[{id:'r1',version:'1',entries:[]}]);assert.equal(await readLedgerCache(scope),null);
 await saveLedgerAccounts(scope,[{id:'r2',version:'2',entries:[]}],true);assert.deepEqual((await readLedgerCache(scope))?.map(a=>a.id),['r2']);
});
test('authentication errors explain offline sign-in without revealing whether an email exists',()=>{
 assert.equal(authErrorMessage({code:'auth/user-not-found'}),authErrorMessage({code:'auth/wrong-password'}));assert.match(authErrorMessage({code:'auth/network-request-failed'}),/offline/);assert.match(authErrorMessage({code:'auth/account-not-approved'}),/approved/);
});

test('pending and cancelled verification states survive durable offline cache reloads',async()=>{const scope='verification-cache:salesman';const record:Retailer={id:'r',name:'Shop',phone:'',location:'',area:'',asOf:today(),opening:[10000,0,0,0]};const entry:Entry={id:'e',retailerId:'r',type:'recovery',amount:2000,note:'Cash',date:today(),dueDate:'',createdAt:'now',createdBy:'sales',createdRole:'salesman',status:'pending'};await saveLedgerAccounts(scope,[{id:'r',version:'v1',entries:[entry]}],true);const pending=(await readLedgerCache(scope))![0].entries;assert.equal(pending[0].status,'pending');assert.equal(ledger(record,pending).balance,8000);await saveLedgerAccounts(scope,[{id:'r',version:'v2',entries:[{...entry,status:'cancelled',reviewedBy:'admin',reviewedAt:'now'}]}]);const cancelled=(await readLedgerCache(scope))![0].entries;assert.equal(cancelled[0].reviewedBy,'admin');assert.equal(ledger(record,cancelled).balance,10000);});
