import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LedgerSynchronizer} from '../lib/ledger-synchronizer';
import {ledger,type Entry,type Retailer} from '../lib/ledger';
import {ledgerVersion} from '../lib/ledger-sync';
import type {CachedAccount} from '../lib/ledger-cache';

const retailer=(id:string):Retailer=>({id,name:id,area:'',phone:'',location:'',opening:[0,0,0,10000],asOf:'2026-10-20'});
const entry=(id:string,retailerId='r1',amount=1000):Entry=>({id,retailerId,type:'recovery',amount,note:'',date:'2026-10-20',createdAt:'2026-10-20T12:00:00Z',dueDate:''});
function setup(initial:Entry[]=[]){
 let rows=initial,current:Entry[]=[],online=true,pending=false;
 const reads:(string|undefined)[]=[],saves:{rows:CachedAccount[];bootstrap:boolean}[]=[],errors:unknown[]=[];
 const engine=new LedgerSynchronizer({readEntries:async id=>{reads.push(id);return structuredClone(rows.filter(e=>!id||e.retailerId===id));},save:async(records,bootstrap)=>{saves.push({rows:structuredClone(records),bootstrap});},changed:entries=>{current=entries;},stateChanged:()=>{},failed:error=>errors.push(error),online:()=>online,pending:()=>pending});
 engine.retailers=[retailer('r1'),retailer('r2')];engine.serverSeen=true;engine.versions.set('r1','legacy');engine.versions.set('r2','legacy');
 return {engine,reads,saves,errors,get entries(){return current;},setRows:(value:Entry[])=>{rows=value;},offline:()=>{online=false;},setPending:(value:boolean)=>{pending=value;}};
}
test('cold load reads history once and unchanged reopen reads no transactions',async()=>{
 const f=setup([entry('e1')]);await f.engine.sync();assert.deepEqual(f.reads,[undefined]);assert.equal(f.engine.complete,true);assert.equal(f.saves[0].bootstrap,true);assert.equal(f.saves[0].rows.length,2);
 const reopened=setup();reopened.engine.restore(f.saves[0].rows);await reopened.engine.sync();assert.deepEqual(reopened.reads,[]);assert.equal(ledger(retailer('r1'),reopened.entries,'2026-10-20').balance,9000);
});
test('old-entry corrections reload only their account and replace values once',async()=>{
 const f=setup([entry('old'),entry('other','r2',2000)]);await f.engine.sync();f.reads.length=0;
 f.setRows([{...entry('old','r1',4000),updatedAt:'2026-11-25T10:00:00Z'},entry('other','r2',2000)]);f.engine.versions.set('r1','1:1');await f.engine.sync();
 assert.deepEqual(f.reads,['r1']);assert.equal(f.entries.length,2);assert.equal(ledger(retailer('r1'),f.entries,'2026-10-20').balance,6000);assert.equal(ledger(retailer('r2'),f.entries,'2026-10-20').balance,8000);
});
test('write during bootstrap causes an account reload and is never checkpointed away',async()=>{
 let release!:(rows:Entry[])=>void;const f=setup();
 const engine=new LedgerSynchronizer({readEntries:async id=>id?[entry('inserted')]:new Promise(resolve=>{release=resolve;}),save:async()=>{},changed:()=>{},stateChanged:()=>{},failed:e=>{throw e;},online:()=>true,pending:()=>false});
 engine.retailers=f.engine.retailers;engine.serverSeen=true;engine.versions.set('r1','legacy');engine.versions.set('r2','legacy');const running=engine.sync();engine.versions.set('r1','new');release([]);await running;
 assert.equal(engine.accounts.get('r1')?.version,'new');assert.equal(engine.accounts.get('r1')?.entries[0].id,'inserted');
});
test('second correction while an account fetch is in flight is fetched again',async()=>{
 let resolveRead!:(rows:Entry[])=>void,calls=0;const seen:Entry[][]=[];
 const engine=new LedgerSynchronizer({readEntries:async()=>++calls===1?new Promise(resolve=>{resolveRead=resolve;}):[entry('e','r1',3000)],save:async()=>{},changed:rows=>seen.push(rows),stateChanged:()=>{},failed:e=>{throw e;},online:()=>true,pending:()=>false});
 engine.restore([{id:'r1',version:'old',entries:[entry('e')]}]);engine.retailers=[retailer('r1')];engine.serverSeen=true;engine.versions.set('r1','v1');const running=engine.sync();engine.versions.set('r1','v2');resolveRead([entry('e','r1',2000)]);await running;
 assert.equal(calls,2);assert.equal(engine.accounts.get('r1')?.version,'v2');assert.equal(seen.at(-1)?.[0].amount,3000);
});
test('failed bootstrap is not complete and retry reads full history again',async()=>{
 let fail=true;const errors:unknown[]=[];
 const engine=new LedgerSynchronizer({readEntries:async()=>{if(fail)throw Error('disconnected');return [entry('e')];},save:async()=>{},changed:()=>{},stateChanged:()=>{},failed:e=>errors.push(e),online:()=>true,pending:()=>false});engine.retailers=[retailer('r1')];engine.serverSeen=true;
 await engine.sync();assert.equal(engine.complete,false);assert.equal(engine.failed,true);assert.equal(errors.length,1);fail=false;await engine.sync();assert.equal(engine.complete,true);assert.equal(engine.failed,false);
});
test('failed durable transaction does not advance a trusted account version',async()=>{
 const engine=new LedgerSynchronizer({readEntries:async()=>[entry('e','r1',4000)],save:async()=>{throw Error('disk full');},changed:()=>{},stateChanged:()=>{},failed:()=>{},online:()=>true,pending:()=>false});engine.restore([{id:'r1',version:'old',entries:[entry('e')]}]);engine.retailers=[retailer('r1')];engine.serverSeen=true;engine.versions.set('r1','new');await engine.sync();assert.equal(engine.accounts.get('r1')?.version,'old');assert.equal(engine.failed,true);
});
test('offline cache retains complete balances and queued writes overlay without duplication',async()=>{
 const f=setup();f.engine.restore([{id:'r1',version:'legacy',entries:[entry('e')]}]);f.offline();f.engine.optimistic.set('e',entry('e','r1',2000));f.engine.optimistic.set('queued',entry('queued'));f.engine.publish();await f.engine.sync();assert.deepEqual(f.reads,[]);assert.equal(f.entries.length,2);assert.equal(ledger(retailer('r1'),f.entries,'2026-10-20').balance,7000);
 f.engine.optimistic.delete('queued');f.engine.publish();assert.equal(ledger(retailer('r1'),f.entries,'2026-10-20').balance,8000);
});
test('acknowledged new entries clear optimistic overlay even if corrected before the fetch',async()=>{
 const f=setup();f.engine.restore([{id:'r1',version:'old',entries:[]}]);f.engine.optimistic.set('new',entry('new'));f.setRows([entry('new','r1',5000)]);f.engine.versions.set('r1','new');await f.engine.sync();assert.equal(f.engine.optimistic.size,0);assert.equal(f.entries[0].amount,5000);
});
test('new account is loaded once and unrelated profile changes need no entry reads',async()=>{
 const f=setup();await f.engine.sync();f.reads.length=0;f.engine.retailers.push(retailer('new'));f.engine.versions.set('new','legacy');await f.engine.sync();assert.deepEqual(f.reads,['new']);f.reads.length=0;f.engine.retailers[0].area='Aabpara';await f.engine.sync();assert.deepEqual(f.reads,[]);
});
test('disposed session does not publish or save late network results',async()=>{
 let release!:(rows:Entry[])=>void,saved=0;const engine=new LedgerSynchronizer({readEntries:()=>new Promise(resolve=>{release=resolve;}),save:async()=>{saved++;},changed:()=>{},stateChanged:()=>{},failed:()=>{},online:()=>true,pending:()=>false});engine.serverSeen=true;const running=engine.sync();engine.dispose();release([entry('e')]);await running;assert.equal(saved,0);assert.equal(engine.complete,false);
});
test('signal versions preserve server timestamp nanoseconds',()=>{assert.notEqual(ledgerVersion({seconds:1,nanoseconds:1}),ledgerVersion({seconds:1,nanoseconds:2}));assert.equal(ledgerVersion(undefined),'legacy');});

test('a remote cancellation replaces cached pending state and restores balance without reloading other accounts',async()=>{const pending={...entry('e'),status:'pending' as const};const s=setup([pending]);await s.engine.sync();assert.equal(ledger(retailer('r1'),s.entries,'2026-10-20').balance,9000);s.setRows([{...pending,status:'cancelled'}]);s.engine.versions.set('r1','reviewed-v2');await s.engine.sync();assert.deepEqual(s.reads,[undefined,'r1']);assert.equal(s.entries[0].status,'cancelled');assert.equal(ledger(retailer('r1'),s.entries,'2026-10-20').balance,10000);});
