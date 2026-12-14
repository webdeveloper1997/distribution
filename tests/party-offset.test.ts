import test from 'node:test';
import assert from 'node:assert/strict';
import {matchReason,offsetEffect,offsetLimit,pairId,partySearch,type Party} from '../lib/party-offset';
const customer:Party={kind:'customer',id:'a',name:'Imran Khan (Customers)',phone:'+92 300 1234567'};
const vendor:Party={kind:'vendor',id:'b',name:'Imran khan'};
test('matching works across account labels and Pakistan phone formats',()=>{
 assert.equal(matchReason(customer,vendor),'Same name');
 assert.equal(matchReason({...customer,name:'Daniyal Traders'},{...vendor,name:'Danyal Oil Trader'}),'Similar name');
 assert.equal(matchReason(customer,{...vendor,name:'Another shop',contacts:[{phone:'03001234567'}]}),'Same phone');
 assert.equal(partySearch(customer,'03001234567'),true);
 assert.equal(pairId(customer,vendor),pairId(vendor,customer));
});
test('both debts fall by the exact amount, including paisa and reverse-direction advances',()=>{
 assert.deepEqual(offsetEffect(50000000,-1700000,1700000),{delta:-1700000,firstAfter:48300000,secondAfter:0});
 assert.deepEqual(offsetEffect(-5001,7234,451),{delta:451,firstAfter:-4550,secondAfter:6783});
 for(const request of [0,-1,5002,1.25,NaN])assert.throws(()=>offsetEffect(-5001,7234,request));
 for(const pair of [[4,4],[0,-8],[-4,-4]])assert.equal(offsetLimit(pair[0],pair[1]),0);
});
