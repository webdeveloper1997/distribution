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
async function clickReal(text){const p=await evaluate(`(()=>{const dialogs=[...document.querySelectorAll('[role=dialog]')],root=dialogs.at(-1)??document,b=[...root.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)});if(!b)throw Error('Missing button '+${JSON.stringify(text)});b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...p});await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...p});}
async function fit(label){const result=await evaluate("(()=>{const f=document.querySelector('.dsr-step-footer').getBoundingClientRect(),nav=document.querySelector('.bottom-nav').getBoundingClientRect();return {footer:f.bottom,nav:nav.top,width:document.documentElement.scrollWidth,viewport:innerWidth};})()");assert.ok(result.footer<=result.nav+1,label+' fixed footer '+JSON.stringify(result));assert.ok(result.width<=result.viewport+1,label+' no horizontal overflow');}
async function confirm(){await until("document.querySelector('.settlement-confirm')");await clickReal('Confirm');await until("!document.querySelector('.settlement-confirm')&&!document.querySelector('.approval-progress')");}
async function shareFiles(text){await evaluate("Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>true});Object.defineProperty(navigator,'share',{configurable:true,value:async d=>{globalThis.__dsrShared=d.files;}})");await clickReal(text);await until('globalThis.__dsrShared?.length');}
try{
 for(const role of ['admin','accountant']){
  await go('dsr-workflow',role,390);await until("document.querySelector('.dsr-date-step input')");await fit('Date');await writeFile('/tmp/dsr-step-date-'+role+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
  assert.equal(await evaluate("document.querySelectorAll('.expense-panel,.dsr-channel-card,.dsr-cash-card').length"),0);await clickReal('Next');await until("document.querySelector('.dsr-entry-card')");await fit('Review');assert.equal(await evaluate("document.querySelectorAll('.dsr-entry-card').length"),1);await clickReal('Next');await until("document.querySelector('.expense-panel')");assert.match(await evaluate("document.querySelector('.dsr-step-body').textContent"),/Private salary fixture/);await fit('Expenses');assert.equal(await evaluate("[...document.querySelectorAll('.dsr-step-footer button')].at(-1).disabled"),true);await clickReal('Verify expense');await until("globalThis.__qaStore.expenses.find(e=>e.id==='food-1').status==='approved'");await clickReal('Next');await until("document.querySelectorAll('.dsr-channel-card').length===2");
  assert.equal(await evaluate("globalThis.__qaStore.expenses.find(e=>e.id==='food-1').status"),'approved');assert.equal(await evaluate("[...document.querySelectorAll('.dsr-step-footer button')].at(-1).disabled"),true);
  await evaluate("globalThis.__qaTransactionDelay=600");
  for(const bank of ['Muhammad Easypaisa','Albaraka']){
   await evaluate(`[...document.querySelectorAll('.dsr-channel-card')].find(c=>c.textContent.includes(${JSON.stringify(bank)})).querySelector('button.primary').click()`);
   await until("document.querySelector('.settlement-confirm')");await clickReal('Confirm');
   await until("document.querySelector('.approval-progress')");
   if(bank==='Muhammad Easypaisa')assert.equal(await evaluate("[...document.querySelectorAll('.dsr-channel-card')].find(c=>c.textContent.includes('Albaraka')).querySelector('button.primary').disabled"),false);
   await until("!document.querySelector('.approval-progress')");
  }
  await evaluate("globalThis.__qaTransactionDelay=0");
  await fit('Payments');assert.match(await evaluate("document.querySelector('.dsr-cash-card').textContent"),/Rs 1,450/);
  await clickReal('Verify cash & approve DSR');await confirm();await until("document.querySelector('.dsr-report-preview img')?.naturalWidth===1200");
  assert.equal(await evaluate("globalThis.__qaStore.entries.every(e=>e.status==='approved')"),true);
  assert.equal(await evaluate("globalThis.__qaStore.cashAccounts.find(a=>a.id==='cash').balance"),65335000);
  assert.equal(await evaluate("globalThis.__qaStore.dsrCashRequests[0].amount"),145000);
  assert.equal(await evaluate("globalThis.__qaStore.inventoryProducts.find(p=>p.id==='product-0').quantityPieces"),119);
  const before=await evaluate('JSON.stringify(globalThis.__qaStore)');await shareFiles('Share PDF');const pdf=await evaluate("(async()=>{const f=globalThis.__dsrShared[0],b=await f.arrayBuffer();let s='';for(const v of new Uint8Array(b))s+=String.fromCharCode(v);return {type:f.type,name:f.name,data:btoa(s)};})()");assert.equal(pdf.type,'application/pdf');if(role==='admin')await writeFile('/tmp/dsr-report-sample.pdf',Buffer.from(pdf.data,'base64'));
  await evaluate('globalThis.__dsrShared=null');await shareFiles(await evaluate("[...document.querySelectorAll('.dsr-export-actions button')].find(b=>b.textContent.includes('Share image')).textContent.trim()"));const images=await evaluate("Promise.all(globalThis.__dsrShared.map(async f=>{const b=await f.arrayBuffer();let s='';for(const v of new Uint8Array(b))s+=String.fromCharCode(v);return {type:f.type,data:btoa(s)};}))");assert.ok(images.length>=1);assert.equal(images.every(f=>f.type==='image/png'),true);if(role==='admin')for(let i=0;i<images.length;i++)await writeFile('/tmp/dsr-report-page-'+(i+1)+'.png',Buffer.from(images[i].data,'base64'));
  assert.equal(await evaluate('JSON.stringify(globalThis.__qaStore)'),before,'Generation and sharing never persist images/PDFs or alter financial data');await fit('Report');await writeFile('/tmp/dsr-report-approved-'+role+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));await clickReal('Another date');await clickReal('View approved report');await until("document.querySelector('.dsr-report-preview img')?.naturalWidth===1200");assert.equal(await evaluate('JSON.stringify(globalThis.__qaStore)'),before,'Existing approved DSR reopens and regenerates without writes');
  await go('dsr-workflow&handover=received',role,320);await until("document.querySelector('.dsr-date-step input')");
  for(let i=0;i<3;i++){await until("![...document.querySelectorAll('.dsr-step-footer button')].at(-1).disabled");await clickReal('Next');}
  assert.match(await evaluate("document.querySelector('.dsr-cash-card').textContent"),/Rs 0/);
  await clickReal('Approve DSR');await confirm();await until("document.querySelector('.dsr-report-preview img')?.naturalWidth===1200");
  assert.equal(await evaluate("globalThis.__qaStore.cashHandovers.length"),1);
  assert.equal(await evaluate("globalThis.__qaStore.staffCashAccounts.find(a=>a.id===globalThis.__dsrFixture.bid).pending"),2500000);
  console.log('PASS:',role,'verify net cash beside the banks and share before receipt');

 }
 await go('dsr-workflow&sync=retry','admin',390);
 await until("document.querySelector('.dsr-step-body [role=alert]')?.textContent.includes('Could not sync staff cash handovers')");
 assert.equal(await evaluate("[...document.querySelectorAll('.dsr-step-footer button')].at(-1).disabled"),true);
 await clickReal('Retry sync');
 await until("!document.querySelector('.dsr-step-body [role=alert]')&&![...document.querySelectorAll('.dsr-step-footer button')].at(-1).disabled");
 await clickReal('Next');await until("document.querySelector('.dsr-entry-card')");
 console.log('PASS: failed handover sync identifies the source and retry restores the DSR without reloading');
 for(const role of ['admin','accountant']){
  await go('staff-transfers&dsr-cash=yes',role,320);
  await until("document.querySelector('[aria-label=\"DSR cash receipts\"]')?.textContent.includes('Awaiting receipt')");
  const starting=await evaluate("globalThis.__qaStore.cashAccounts.find(a=>a.id==='cash').balance");
  await clickReal('Reject');await clickReal('No, not received');
  await until("document.querySelector('[aria-label=\"DSR cash receipts\"]')?.textContent.includes('Not received yet')");
  assert.equal(await evaluate("globalThis.__qaStore.cashAccounts.find(a=>a.id==='cash').balance"),starting);
  await clickReal('Approve');await clickReal('Yes, received');
  await until("document.querySelector('[aria-label=\"DSR cash receipts\"]')?.textContent.includes('Cash receipt confirmed')");
  assert.equal(await evaluate("globalThis.__qaStore.cashAccounts.find(a=>a.id==='cash').balance"),starting+1800000);
  console.log('PASS:',role,'No preserves cash and Yes posts the fixed total without an amount input');
 }
 for(const role of ['salesman','zic-salesperson']){await go('dsr-workflow',role,320);await until("document.querySelector('.daily-settlement')");assert.doesNotMatch(await evaluate("document.querySelector('.daily-settlement').textContent"),/Private salary fixture|Approve DSR|Share PDF/);console.log('PASS:',role,'own data only; no private expenses or approved all-staff export');}
 await go('dsr-workflow','salesman',320);
 await until("[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Close the Day'&&!b.disabled)");
 await clickReal('Close the Day');await confirm();
 await until("document.querySelector('.dsr-close-action').textContent.includes('Day closed')");
 await evaluate("(async()=>{const row=globalThis.__qaStore.entries.find(e=>e.id==='dsr-cash-recovery');await globalThis.__qaPostEntry({...row,id:'after-day-close',number:'REC-004444'});})()");
 await until("document.querySelector('.dsr-close-action').textContent.includes('Close the Day again')");
 await clickReal('Close the Day again');await confirm();
 await until("globalThis.__qaStore.dsrDayClosures[0].version===2");
 for(const role of ['admin','accountant']){
  await go('retailers&day-close=notice',role,320);await until("document.querySelector('.dsr-close-notice button')");
  const date=await evaluate("globalThis.__qaStore.dsrDayClosures[0].date");
  await evaluate("document.querySelector('.dsr-close-notice button').click()");
  await until("document.querySelector('[aria-label=\"DSR date\"]')");
  assert.equal(await evaluate("document.querySelector('[aria-label=\"DSR date\"]').value"),date);
  await until("document.querySelector('.dsr-date-step').textContent.includes('changed after Tajammul closed')");
 }
 console.log('PASS: Tajammul closes and re-closes after a late entry; both managers open the notified DSR date');
}finally{socket.close();}
