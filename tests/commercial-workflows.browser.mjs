// Synthetic regression: localhost:3011 preview and isolated Chrome CDP:19224.
// Requires node scripts/mobile-ui-preview.mjs, localhost:3011 and isolated Chrome CDP:19224.
// Synthetic records only; never signs into or writes to production.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
const tabs=await (await fetch('http://127.0.0.1:19224/json')).json(),socket=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise(r=>socket.addEventListener('open',r,{once:true}));let id=0;const pending=new Map();socket.addEventListener('message',event=>{const m=JSON.parse(event.data);if(pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}});
function send(method,params={}){return new Promise((resolve,reject)=>{const n=++id;pending.set(n,{resolve,reject});const timeout=setTimeout(()=>{if(pending.delete(n))reject(Error('Browser request timed out: '+method));},10000);timeout.unref();socket.send(JSON.stringify({id:n,method,params}));});}
async function evaluate(expression){const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;}
async function until(expression){const end=Date.now()+30000;while(Date.now()<end){try{if(await evaluate('Boolean('+expression+')'))return;}catch{}await new Promise(r=>setTimeout(r,200));}throw Error('Timed out: '+expression+'\n'+await evaluate('document.body.innerText'));}
async function click(text){console.log('Click:',text);await evaluate(`(()=>{const dialogs=[...document.querySelectorAll('[role=dialog]')],root=dialogs.at(-1)??document;const e=[...root.querySelectorAll('button,a')].find(x=>x.textContent.trim()===${JSON.stringify(text)});if(!e)throw Error('Missing '+${JSON.stringify(text)});e.click();})()`);}



let run=0;
async function fill(selector,value){await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`);}
async function go(screen,role,width=390){await send('Emulation.setDeviceMetricsOverride',{width,height:720,deviceScaleFactor:1,mobile:true});await send('Page.navigate',{url:'http://127.0.0.1:3011/?screen='+screen+'&role='+role+'&run='+(++run)});await until(`document.documentElement.dataset.mobileRun===${JSON.stringify(String(run))}&&document.querySelector('main')`);}

try{
 for(const role of ['admin','accountant']){
  await go('customer-advance',role);await until("document.querySelector('.customer-details')");await click('Sale');assert.equal(await evaluate("document.querySelectorAll('.sale-choice-sheet button.full').length"),2);await click('Credit / Advance Sale');await click('Next');await click('Add product');
  await until("document.querySelector('.stock-choice')");await evaluate("document.querySelector('.stock-choice').click()");await fill('[aria-label="Cartons"]','2');await click('Next');
  await evaluate("document.querySelector('input[value=total]').click()");await fill('[aria-label="Price (Rs)"]',role==='admin'?'3000.01':'6500.01');await click('Add to bill');await click('Next');await until("document.querySelector('.wizard-review')");
  assert.match(await evaluate("document.querySelector('.wizard-review').textContent"),role==='admin'?/Advance remainingRs 1,999.99/:/Balance dueRs 1,500.01/);
  const before=await evaluate("globalThis.__qaStore.cashAccounts.map(a=>a.balance)");
  await click('Save credit / advance sale');await until("globalThis.__qaStore.entries.some(e=>e.type==='sale'&&e.retailerId==='customer-named')");
  assert.deepEqual(await evaluate("globalThis.__qaStore.cashAccounts.map(a=>a.balance)"),before);
  assert.equal(await evaluate("globalThis.__qaStore.entries.find(e=>e.type==='sale'&&e.retailerId==='customer-named').balanceAfter"),role==='admin'?-199999:150001);
  await go('family-friends',role);await click('Add person');await fill('[aria-label="Financing name"]','Test receivable');
  await evaluate("(()=>{const s=document.querySelector('.finance-dialog select');s.value='receivable';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await fill('.finance-dialog input[inputmode="decimal"]','123.45');await click('Save');
  await until("globalThis.__qaStore.financeAccounts.some(a=>a.name==='Test receivable'&&a.direction==='receivable'&&a.outstandingPaisa===12345)");
 }
 await go('assets','admin');await fill('.customer-form input[maxlength]','Test office equipment');await fill('.customer-form input[inputmode="decimal"]','50000');await click('Add asset');await until("document.querySelector('.vendor-summary-value')?.textContent.includes('50,000')");
 for(const role of ['accountant','salesman','zic-salesperson']){await go('menu',role);await until("document.querySelector('.admin-menu')");assert.doesNotMatch(await evaluate("document.querySelector('.admin-menu').textContent"),/Assets/);}
 console.log('PASS: customer advance, total line price, receivable creation and admin-only assets on mobile.');
}finally{socket.close();}
