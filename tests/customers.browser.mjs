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
  await go('customers',role,320);await until("document.querySelectorAll('.customer-card').length===2");assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'),true);
  await writeFile('/tmp/'+role+'-customers.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await click('New customer');await until("document.querySelector('.customer-form input')");await evaluate("document.querySelector('.customer-form input').focus()");for(const ch of 'Anwar'){await send('Input.insertText',{text:ch});assert.equal(await evaluate("document.activeElement===document.querySelector('.customer-form input')"),true);}
  await fill('.customer-form input','');await click('Create customer');await until("document.querySelector('.customer-details')?.textContent.includes('Walk-in Customer')");
  assert.match(await evaluate("document.querySelector('.customer-details').textContent"),/Outstanding balanceRs 0/);
  for(const credit of [true,false]){
   await click('Sale');await click(credit?'Credit / Advance Sale':'Cash Sale');await until("document.querySelector('[aria-label=\"Entry date\"]')");await click('Next');await click('Add product');await until("document.querySelector('.stock-choice')");await evaluate("document.querySelector('.stock-choice').click()");await fill('[aria-label="Loose pieces"]','1');await click('Next');await fill('[aria-label="Price (Rs)"]','750.14');await click('Add to bill');await click('Next');if(!credit)await click('Cash');await click('Add discount');await until("document.querySelector('#sale-discount')");await fill('#sale-discount','0.14');await click('Next');await click(credit?'Save credit / advance sale':'Save cash sale');
   await until("document.querySelector('.receipt-image')?.naturalWidth===1200");const copy=await evaluate("document.querySelector('.customer-receipt').textContent");assert.match(copy,/Customer: Walk-in Customer/);assert.match(copy,/Discount: − Rs 0.14/);assert.match(copy,/Balance after entry: Rs 750/);assert.match(copy,credit?/CREDIT SALE INVOICE/:/CASH SALE INVOICE/);
   await evaluate("document.querySelector('[aria-label=\"Close receipt\"]').click()");await until("document.querySelector('.customer-details')");
  }
  await click('Recovery');await until("document.querySelector('[aria-label=\"Entry date\"]')");await click('Next');await fill('#entry-amount','100');await click('Next');await click('Cash');await click('Save recovery');await until("document.querySelector('.receipt-image')?.naturalWidth===1200");assert.match(await evaluate("document.querySelector('.customer-receipt').textContent"),/Balance after entry: Rs 650/);
  await evaluate("document.querySelector('[aria-label=\"Close receipt\"]').click()");await until("document.querySelector('.customer-details')");assert.match(await evaluate("document.querySelector('.customer-details').textContent"),/Outstanding balanceRs 650/);
  const posted=await evaluate("globalThis.__qaStore.entries.filter(e=>globalThis.__qaStore.retailers.some(c=>c.id===e.retailerId&&c.accountType==='customer'))");assert.equal(posted.length,3);assert.equal(posted.every(e=>e.createdName===(role==='admin'?'Muhammad':'Imran')),true);
  await evaluate("document.querySelector('[aria-label=\"Close customer\"]').click()");await until("document.querySelectorAll('.customer-card').length===3");
  await writeFile('/tmp/'+role+'-customers-with-sales.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));console.log('PASS:',role,'optional walk-in creation, continuous typing, credit/cash inventory sale, discounts, receipts, recovery and customer balance');
 }
 for(const role of ['salesman','zic-salesperson']){await go('menu',role);await until("document.querySelector('.admin-menu')");assert.doesNotMatch(await evaluate("document.querySelector('.admin-menu').textContent"),/Customers/);await go('customers',role);assert.equal(await evaluate("document.querySelectorAll('.customers-page').length"),0);console.log('PASS:',role,'customer menu and deep-linked section unavailable');}
 await go('retailers','admin');await until("document.querySelector('.retailer-card')");assert.doesNotMatch(await evaluate("document.querySelector('.retailer-list').textContent"),/Walk-in Customer|Customer Anwar/);console.log('PASS: customers excluded from retailer directory');
}finally{socket.close();}
