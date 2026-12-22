import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dsrStaffCash,assertDSRCashAmount} from '../lib/dsr-staff-cash';
import type {Entry} from '../lib/ledger';
import type {StaffTransfer} from '../lib/staff-transfers';
import type {Handover,Expense} from '../lib/expenses';
import {cashRequestsMatch,type SettlementReport} from '../lib/settlement';
test('late acceptance puts recipient cash on the acceptance day and invalidates an older cash request',()=>{
 const late={id:'late',date:'2026-12-20',senderId:'h',recipientId:'t',recipientKind:'staff',status:'received',amount:850000,receivedAt:'2026-12-22T07:19:22.003Z'} as StaffTransfer;
 assert.equal(dsrStaffCash('2026-12-20',[],[],[],[late]).find(r=>r.id==='h')!.outgoing,850000);
 assert.ok(!dsrStaffCash('2026-12-20',[],[],[],[late]).some(r=>r.id==='t'));
 const entries=[{id:'cash',date:'2026-12-22',createdBy:'t',amount:10340000,type:'recovery',cashCustody:'staff',paymentAccount:'cash',status:'approved'}] as Entry[];
 assert.equal(dsrStaffCash('2026-12-22',entries,[],[],[late]).find(r=>r.id==='t')!.remaining,11190000);
 const report:SettlementReport={date:'2026-12-22',version:1,cashRequests:{'2026-12-22-1-t':10340000},entryVersions:{},expenseVersions:{},handoverIds:[],approvedBy:'admin',approvedName:'Admin',approvedAt:''};
 assert.equal(cashRequestsMatch(report,entries,[],[],[late]),false);
 const corrected={...report,cashRequests:{'2026-12-22-1-t':11190000}};
 assert.equal(cashRequestsMatch(corrected,entries,[],[],[late]),true);
 const paid={id:'receipt',date:'2026-12-22',staffId:'t',amount:11190000,dsrRequestId:'2026-12-22-1-t'} as Handover;
 assert.equal(cashRequestsMatch(corrected,entries,[],[paid],[late]),true);
 assert.equal(dsrStaffCash('2026-12-22',entries,[],[paid],[late]).find(r=>r.id==='t')!.remaining,0);
});
const date='2026-12-13',receipt={id:'r',date,createdBy:'h',amount:1850000,type:'recovery',cashCustody:'staff',paymentAccount:'cash',status:'pending'} as Entry;
const transfer={id:'t',date,senderId:'h',senderName:'Hassan',recipientId:'t',recipientName:'Tajammul',recipientKind:'staff',status:'received',amount:1850000} as StaffTransfer;
test('a confirmed handover clears the sender DSR and creates a recipient obligation without company cash',()=>{
 const rows=dsrStaffCash(date,[receipt],[],[],[transfer]),h=rows.find(r=>r.id==='h')!,t=rows.find(r=>r.id==='t')!;
 assert.equal(h.remaining,0);assert.equal(h.needsHandover,false);assert.equal(t.remaining,1850000);assert.equal(t.needsHandover,true);assert.equal(t.received,0);
 const paid=dsrStaffCash(date,[receipt],[],[{id:'paid',date,staffId:'t',amount:1850000} as Handover],[transfer]);assert.equal(paid.find(r=>r.id==='t')!.remaining,0);assert.ok(paid.every(r=>!r.needsHandover));
});
test('pending/cancelled transfers cannot discharge cash and another date never changes the selected day',()=>{
 for(const status of ['pending','cancelled'] as const)assert.equal(dsrStaffCash(date,[receipt],[],[],[{...transfer,status}])[0].needsHandover,true);
 assert.equal(dsrStaffCash('2026-12-12',[],[],[],[transfer]).length,0);
 assert.equal(dsrStaffCash(date,[receipt,{...receipt,id:'today',date:'2026-12-14',amount:2500000}],[],[],[transfer]).find(r=>r.id==='h')!.remaining,0);
});
test('company handovers and daily expenses count once; explicit partial/zero receipts retain their reconciliation',()=>{
 const expense={id:'e',date,staffId:'h',account:'staff',amount:5000,status:'approved',origin:'dsr'} as Expense;
 const rows=dsrStaffCash(date,[receipt],[expense],[],[]);assert.equal(rows[0].remaining,1845000);
 const company={...transfer,recipientKind:'cash' as const,recipientId:'imran'},handover={id:'paid',date,staffId:'h',amount:1850000} as Handover;
 const settled=dsrStaffCash(date,[receipt],[],[handover],[company]);assert.equal(settled[0].remaining,0);assert.equal(settled[0].outgoing,0);
 for(const amount of [0,50000])assert.equal(dsrStaffCash(date,[{...receipt,status:'approved'}],[],[{...handover,amount}],[])[0].needsHandover,false);
});

test('a new pending cash receipt after an earlier handover still needs reconciliation',()=>{
 const h={id:'paid',date,staffId:'h',amount:1850000} as Handover;
 const late={...receipt,id:'late',amount:50000};
 assert.equal(dsrStaffCash(date,[{...receipt,status:'approved'},late],[],[h],[])[0].needsHandover,true);
});

test('12 December excludes 13 December incoming cash, even when the current wallet contains it',()=>{
 const dec12='2026-12-12',dec13='2026-12-13',sale={...receipt,createdBy:'t',date:dec12,amount:8750000,status:'approved' as const};
 const expenses=[{origin:'dsr',date:dec12,staffId:'t',account:'staff',status:'approved',amount:227000}] as Expense[];
 const state=dsrStaffCash(dec12,[sale],expenses,[],[{...transfer,date:dec13}]).find(r=>r.id==='t')!;
 assert.equal(state.remaining,8523000);assert.equal(state.incoming,0);
 assert.throws(()=>assertDSRCashAmount(10373000,state.remaining),/Only Rs 85,230/);
 assert.doesNotThrow(()=>assertDSRCashAmount(8523000,state.remaining));
});
