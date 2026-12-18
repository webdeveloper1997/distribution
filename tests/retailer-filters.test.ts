import {test} from 'node:test';import assert from 'node:assert/strict';
import {matchesRetailerTags,inactivityCutoff,lastRetailerTransaction} from '../lib/retailer-filters';import type {Retailer,Entry} from '../lib/ledger';
const r:Retailer={id:'r1',name:'Shop',area:'',phone:'',location:'',opening:[0,0,0,0],asOf:'2026-11-22'};
const adjustment:Entry={id:'a1',retailerId:r.id,type:'adjustment',amount:-500,note:'Reconciled',date:r.asOf,dueDate:'',createdAt:r.asOf};
test('retailer adjustment filter uses account IDs and includes both directions',()=>{assert.equal(matchesRetailerTags(r,[adjustment],'adjustment',''),true);assert.equal(matchesRetailerTags(r,[{...adjustment,amount:500}],'adjustment',''),true);assert.equal(matchesRetailerTags(r,[{...adjustment,retailerId:'other'}],'adjustment',''),false);assert.equal(matchesRetailerTags(r,[adjustment],'sale',''),false);});
test('legacy retailers are unverified and filters combine',()=>{assert.equal(matchesRetailerTags(r,[],'','verified'),false);assert.equal(matchesRetailerTags(r,[],'','unverified'),true);assert.equal(matchesRetailerTags({...r,balanceVerified:true},[],'','verified'),true);assert.equal(matchesRetailerTags({...r,balanceVerified:true},[],'adjustment','verified'),false);assert.equal(matchesRetailerTags({...r,balanceVerified:true},[adjustment],'adjustment','verified'),true);assert.equal(matchesRetailerTags({...r,balanceVerified:false},[adjustment],'adjustment','verified'),false);});

test('cash sale filters match independently of credit sales, including merged source IDs',()=>{const cash:Entry={...adjustment,type:'cash-sale',amount:500};assert.equal(matchesRetailerTags(r,[cash],'cash-sale',''),true);assert.equal(matchesRetailerTags(r,[cash],'sale',''),false);assert.equal(matchesRetailerTags(r,[{...cash,retailerId:'source'}],'cash-sale','',new Set([r.id,'source'])),true);});

test('inactivity subtracts calendar months and clamps short months',()=>{
 assert.equal(inactivityCutoff('2026-12-14',2),'2026-10-14');
 assert.equal(inactivityCutoff('2027-03-31',1),'2027-02-28');
 assert.equal(inactivityCutoff('2028-03-31',1),'2028-02-29');
 assert.equal(inactivityCutoff('2027-01-31',3),'2026-10-31');
});
test('last transaction includes pending financial activity and merged source accounts, while ignoring notes and cancellations',()=>{
 const entries:Entry[]=[
  {...adjustment,date:'2026-09-01'},
  {...adjustment,id:'merged',retailerId:'source',date:'2026-10-14',type:'recovery',status:'pending'},
  {...adjustment,id:'cancelled',date:'2026-11-10',status:'cancelled'},
  {...adjustment,id:'note',date:'2026-11-11',type:'note-change'},
  {...adjustment,id:'future',date:'2026-12-15'}
 ];
 assert.equal(lastRetailerTransaction(entries,'2026-12-14'),'2026-10-14');
 assert.equal(lastRetailerTransaction([], '2026-12-14'),'');
});

import {hasRetailerCoordinates,matchesRetailerCoordinates} from '../lib/retailer-filters';
test('GPS filter distinguishes coordinate pairs from addresses and rejects out-of-range locations',()=>{
 for(const value of ['33.6938, 73.0652',' -90, +180 ','0,0','+33.1, -.5']){
  assert.equal(hasRetailerCoordinates(value),true);
  assert.equal(matchesRetailerCoordinates(value,'added'),true);
  assert.equal(matchesRetailerCoordinates(value,'missing'),false);
 }
 for(const value of [undefined,'','Main Road Islamabad','33.69','90.01, 73','33, -181','33.7, 73.1, 8']){
  assert.equal(hasRetailerCoordinates(value),false);
  assert.equal(matchesRetailerCoordinates(value,'added'),false);
  assert.equal(matchesRetailerCoordinates(value,'missing'),true);
  assert.equal(matchesRetailerCoordinates(value,''),true);
 }
});
