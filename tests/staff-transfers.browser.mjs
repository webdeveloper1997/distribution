// Run node scripts/mobile-ui-preview.mjs and serve /tmp/recovery-mobile-qa on
// localhost:3011 with isolated Chrome CDP on port 19224. Synthetic records only.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
const tabs=await (await fetch('http://127.0.0.1:19224/json')).json(),socket=new WebSocket(tabs.find(t=>t.type==='page'&&(t.url==='about:blank'||t.url.startsWith('http://127.0.0.1:3011'))).webSocketDebuggerUrl);await new Promise(r=>socket.addEventListener('open',r,{once:true}));let id=0;const pending=new Map();socket.addEventListener('message',event=>{const m=JSON.parse(event.data);if(pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}});
function send(method,params={}){return new Promise((resolve,reject)=>{const n=++id;pending.set(n,{resolve,reject});const timeout=setTimeout(()=>{if(pending.delete(n))reject(Error('Browser request timed out: '+method));},10000);timeout.unref();socket.send(JSON.stringify({id:n,method,params}));});}
async function evaluate(expression){const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;}
async function until(expression){const end=Date.now()+30000;while(Date.now()<end){try{if(await evaluate('Boolean('+expression+')'))return;}catch{}await new Promise(r=>setTimeout(r,200));}throw Error('Timed out: '+expression+'\n'+await evaluate('document.body.innerText'));}
async function click(text){console.log('Click:',text);await evaluate(`(()=>{const dialogs=[...document.querySelectorAll('[role=dialog]')],root=dialogs.at(-1)??document;const e=[...root.querySelectorAll('button,a')].find(x=>x.textContent.trim()===${JSON.stringify(text)});if(!e)throw Error('Missing '+${JSON.stringify(text)});e.click();})()`);}


async function go(screen,role='admin',width=390,height=844){await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});await send('Page.navigate',{url:'http://127.0.0.1:3011/?screen='+screen+'&role='+role});await until(`document.documentElement.dataset.mobileCase===${JSON.stringify(role+':'+screen)} && !!document.querySelector('main')`);await until("document.querySelector('#root')?.textContent.length>20");}

async function fill(selector,value){await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`);}
async function select(selector,value){await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`);}
async function cardButton(id,label){await evaluate(`(()=>{const cards=[...document.querySelectorAll('.staff-transfer-card')],row=globalThis.__qaStore.staffCashTransfers.find(r=>r.id===${JSON.stringify(id)});const card=cards.find(c=>c.querySelector('.staff-transfer-top>b').textContent==='PKR '+new Intl.NumberFormat('en-PK',{maximumFractionDigits:2}).format(row.amount/100)&&c.textContent.includes(row.recipientName));const b=[...card.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)});if(!b)throw Error('Missing action');b.click();})()`);}
for(const width of [320,390]){
 for(const role of ['admin','accountant','salesman','zic-salesperson']){
  await go('staff-transfers',role,width);await until("document.querySelector('.staff-transfer-card')");
  assert(await evaluate("document.documentElement.scrollWidth<=innerWidth+2"));
  if(role==='zic-salesperson'){
   const acknowledged=await evaluate("[...document.querySelectorAll('.staff-transfer-card.received button')].map(b=>b.textContent.trim())");assert.deepEqual(acknowledged,['History']);
   await click('Hand over cash');await until("document.querySelector('[aria-label=\"Cash recipient\"]')");
   assert.equal(await evaluate("document.querySelector('[aria-label=\"Cash recipient\"]').options.length"),3);
   await select('[aria-label="Cash recipient"]','handover-tajammul');await fill('[aria-label="Handover amount"]','200');await click('Submit handover');await until("!document.querySelector('.staff-transfer-dialog')");
   const value=await evaluate("globalThis.__qaStore.staffCashAccounts.find(w=>w.id==='fixture-user').handoverReserved");assert.equal(value,50000);
   await cardButton('0000000000002-imran','Edit');await fill('[aria-label="Handover amount"]','50');await click('Save changes');await until("!document.querySelector('.staff-transfer-dialog')");
   assert.equal(await evaluate("globalThis.__qaStore.staffCashTransfers.find(r=>r.id==='0000000000002-imran').amount"),5000);
  }else if(role==='salesman'||role==='accountant'){
   const id=role==='salesman'?'0000000000001-taj':'0000000000002-imran';
   await cardButton(id,'Receive cash');await click('Confirm receipt');await until("!document.querySelector('.staff-transfer-dialog')");
   assert.equal(await evaluate("globalThis.__qaStore.staffCashTransfers.find(r=>r.id==="+JSON.stringify(id)+").status"),'received');
   const value=await evaluate(role==='salesman'?"globalThis.__qaStore.staffCashAccounts.find(w=>w.id==='fixture-user').balance":"globalThis.__qaStore.cashAccounts.find(w=>w.id==='cash').balance");
   assert.equal(value,role==='salesman'?70000:110000);
   assert(await evaluate("[...document.querySelectorAll('.staff-transfer-card.received button')].every(b=>b.textContent.trim()!=='Edit')"));
  }else{
   await cardButton('0000000000003-received','Edit');await fill('[aria-label="Handover amount"]','60');await fill('[aria-label="Handover correction reason"]','Count reconciled');await click('Save changes');await until("!document.querySelector('.staff-transfer-dialog')");
   const row=await evaluate("globalThis.__qaStore.staffCashTransfers.find(r=>r.id==='0000000000003-received')");assert.equal(row.amount,6000);assert.equal(row.receivedAmount,5000);assert.equal(row.lastActorName,'Muhammad');
  }
  await evaluate("document.querySelector('.staff-transfer-card button:last-child').click()");await until("document.querySelector('[aria-label=\"Handover history\"]')");
  assert.match(await evaluate("document.querySelector('.staff-transfer-events').innerText"),/Hassan|Tajammul|Imran|Muhammad/);
  await evaluate("document.querySelector('[aria-label=\"Close cash handover\"]').click()");
  assert(await evaluate("document.documentElement.scrollWidth<=innerWidth+2"));
  console.log('Passed cash handover UI',role,width);
 }
}
socket.close();
