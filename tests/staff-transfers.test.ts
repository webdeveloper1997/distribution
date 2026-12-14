import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cashTransferRecipient,validateTransferInput,transferWalletDelta,transferCashLegs,type StaffTransfer} from '../lib/staff-transfers';
import {today} from '../lib/ledger';
const pending:StaffTransfer={id:'h',senderId:'hassan',senderName:'Hassan',recipientId:'imran',recipientName:'Imran',recipientKind:'cash',amount:50000,date:today(),note:'',status:'pending',version:1,createdAt:'now',createdBy:'hassan',updatedAt:'now',updatedBy:'hassan',lastEventId:'1',lastActorName:'Hassan',lastReason:''};
test('cash can be handed only to the requested salesman/accountant recipients',()=>{
 assert.equal(cashTransferRecipient('salesman','Tajammul'),true);
 assert.equal(cashTransferRecipient('accountant','Imran'),true);
 for(const [role,name] of [['salesman','Tariq'],['accountant','Tajammul'],['admin','Imran'],['zic-salesperson','Hassan']])assert.equal(cashTransferRecipient(role,name),false);
 validateTransferInput(pending);
 for(const patch of [{amount:0},{amount:1.5},{amount:-1},{recipientId:''},{date:'invalid'}])assert.throws(()=>validateTransferInput({...pending,...patch}));
});
test('pending handovers reserve cash, edits replace reservations, and cancellation releases it',()=>{
 assert.deepEqual(transferWalletDelta(null,pending,'hassan'),{balance:0,reserved:50000});
 const changed={...pending,amount:30000};
 assert.deepEqual(transferWalletDelta(pending,changed,'hassan'),{balance:0,reserved:-20000});
 assert.deepEqual(transferWalletDelta(changed,{...changed,status:'cancelled'},'hassan'),{balance:0,reserved:-30000});
 assert.deepEqual(transferCashLegs(null,pending),[]);
});
test('receipt moves cash once and creates the matching DSR cash-in record for Imran',()=>{
 const received={...pending,status:'received' as const};
 assert.deepEqual(transferWalletDelta(pending,received,'hassan'),{balance:-50000,reserved:-50000});
 assert.deepEqual(transferWalletDelta(pending,received,'imran'),{balance:0,reserved:0});
 assert.deepEqual(transferCashLegs(pending,received),[{leg:'after',amount:50000,date:today()}]);
 const taj={...received,recipientId:'tajammul',recipientName:'Tajammul',recipientKind:'staff' as const};
 assert.deepEqual(transferWalletDelta({...taj,status:'pending'},taj,'tajammul'),{balance:50000,reserved:0});
 assert.deepEqual(transferCashLegs({...taj,status:'pending'},taj),[]);
});
test('admin corrections reverse and repost dated cash records without erasing the original acknowledgement',()=>{
 const received={...pending,status:'received' as const,receivedAmount:50000};
 const changed={...received,amount:30000,date:'2026-11-28',lastReason:'Count corrected'};
 assert.deepEqual(transferWalletDelta(received,changed,'hassan'),{balance:20000,reserved:0});
 assert.deepEqual(transferCashLegs(received,changed),[{leg:'before',amount:-50000,date:today()},{leg:'after',amount:30000,date:'2026-11-28'}]);
 assert.equal(changed.receivedAmount,50000);assert.deepEqual(transferCashLegs(received,{...received,note:'Reference'}),[]);
});
