// Run scripts/entry-wizard-preview.mjs, serve /tmp/recovery-entry-wizard-qa on 3012,
// and start isolated Chrome CDP on 19225. No live data or Firebase connections.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
const tabs=await(await fetch('http://127.0.0.1:19225/json')).json(),socket=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise(r=>socket.addEventListener('open',r,{once:true}));let id=0;const pending=new Map();socket.addEventListener('message',e=>{const m=JSON.parse(e.data),p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}});
function send(method,params={}){return new Promise((resolve,reject)=>{const n=++id;pending.set(n,{resolve,reject});socket.send(JSON.stringify({id:n,method,params}));});}
async function evaluate(expression){const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;}
async function until(expression){for(let i=0;i<100;i++){if(await evaluate('Boolean('+expression+')'))return;await new Promise(r=>setTimeout(r,30));}throw Error('Timed out: '+expression);}
let mode='mouse';
async function click(text){if(mode==='keyboard'){await evaluate(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)});if(!b)throw Error('Missing button');b.focus();})()`);await key(text==='Next'?'Enter':' ',text==='Next'?'Enter':'Space');return;}const box=await evaluate(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)});if(!b)throw Error('Missing '+${JSON.stringify(text)});const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);if(mode==='touch'){await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...box,radiusX:1,radiusY:1}]});await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await new Promise(r=>setTimeout(r,80));return;}await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...box});await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...box});await new Promise(r=>setTimeout(r,50));}
async function key(key,code=key){await send('Input.dispatchKeyEvent',{type:'keyDown',key,code,text:key==='Enter'?'\r':key,windowsVirtualKeyCode:key==='Enter'?13:32});await send('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode:key==='Enter'?13:32});await new Promise(r=>setTimeout(r,50));}
async function unsaved(label){assert.equal(await evaluate('globalThis.__wizardSaved'),0,label+' must not save');}
try{
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:640,deviceScaleFactor:1,mobile:true});
 await send('Emulation.setTouchEmulationEnabled',{enabled:true});
 for(mode of ['mouse','touch','keyboard'])for(const action of ['sale','cash-sale','recovery'])for(const combined of action==='recovery'?[false]:[false,true]){
  await send('Page.navigate',{url:'http://127.0.0.1:3012/?action='+action+(combined?'&combined=1':'')});await until("document.querySelector('.wizard-primary')");if(!combined){await until("document.querySelector('[aria-label=\"Entry date\"]')");await click('Next');await unsaved('Date Next');}await click('Next');if(action!=='sale')await click('Cash');
  assert.equal(await evaluate("document.querySelectorAll('.wizard-review-meta input[type=date]').length"),0);await unsaved(action+' Next '+combined);await until("document.querySelector('.wizard-step-title').textContent.includes('Check and save')");
  if(action!=='recovery'){
   await click('Add discount');await until("document.querySelector('#sale-discount')");await send('Input.insertText',{text:'0.14'});await click('Next');await unsaved('Discount Next');assert.match(await evaluate("document.querySelector('.wizard-review-amount').textContent"),/750/);
   await click('Discount − Rs 0.14');await key('Enter');await unsaved('Discount keyboard Next');
   await evaluate("document.querySelector('.wizard-form').requestSubmit()");await unsaved('Implicit submission');
   if(action==='sale'&&!combined)await writeFile('/tmp/entry-wizard-discount-review.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
  }
  const label=action==='recovery'?'Save recovery':action==='cash-sale'?'Save cash sale':'Save credit sale';await click(label);assert.equal(await evaluate('globalThis.__wizardSaved'),1,'Explicit save only');console.log('PASS:',mode,action,combined?'combined':'standalone','review before save and discount navigation');
 }
 mode='mouse';await send('Page.navigate',{url:'http://127.0.0.1:3012/?action=recovery'});await until("document.querySelector('[aria-label=\"Entry date\"]')");
 await evaluate("(()=>{const e=document.querySelector('[aria-label=\"Entry date\"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'');e.dispatchEvent(new Event('input',{bubbles:true}));})()");await click('Next');await until("document.querySelector('.wizard-error')");await unsaved('Invalid date');
 await evaluate("(()=>{const e=document.querySelector('[aria-label=\"Entry date\"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'2026-11-29');e.dispatchEvent(new Event('input',{bubbles:true}));})()");await click('Next');await until("document.querySelector('#entry-amount')");
 await evaluate("document.querySelector('[aria-label=\"Previous step\"]').click()");await until("document.querySelector('[aria-label=\"Entry date\"]')");assert.equal(await evaluate("document.querySelector('[aria-label=\"Entry date\"]').value"),'2026-11-29');await click('Next');await click('Next');await click('Cash');await click('Save recovery');assert.equal(await evaluate('globalThis.__wizardSavedDate'),'2026-11-29');console.log('PASS: required initial date, invalid date rejection, back navigation and saved date');
 for(const height of [640,320])for(const action of ['sale','cash-sale'])for(const combined of [false,true]){
  mode='mouse';await send('Emulation.setDeviceMetricsOverride',{width:390,height,deviceScaleFactor:1,mobile:true});
  await send('Page.navigate',{url:'http://127.0.0.1:3012/?count=8&action='+action+(combined?'&combined=1':'')});await until("document.querySelector('.wizard-primary')");if(!combined)await click('Next');await until("document.querySelectorAll('.trade-line').length===8");
  assert.equal(await evaluate("document.querySelectorAll('[aria-label=\"Previous products\"],[aria-label=\"Next products\"]').length"),0);
  await evaluate("document.querySelector('.trade-line:last-child').scrollIntoView({block:'center'})");
  assert.equal(await evaluate("(()=>{const l=document.querySelector('.trade-line:last-child').getBoundingClientRect(),f=document.querySelector('.wizard-footer').getBoundingClientRect();return l.bottom<=f.top+1&&f.bottom<=visualViewport.height+1;})()"),true,'Last product reachable and footer visible');
  await click('Next');if(action==='cash-sale')await click('Cash');await unsaved('Eight-product review');
  assert.equal(await evaluate("document.querySelectorAll('.wizard-review-items>div').length"),8,'Every product in review, including combined visits');
  assert.equal(await evaluate("document.querySelectorAll('[aria-label=\"Previous bill items\"],[aria-label=\"Next bill items\"]').length"),0);
  await evaluate("document.querySelector('.wizard-review-items>div:last-child').scrollIntoView({block:'center'})");
  assert.equal(await evaluate("document.querySelector('.wizard-review-items>div:last-child').getBoundingClientRect().bottom<=document.querySelector('.wizard-footer').getBoundingClientRect().top+1"),true);
  if(height===640&&action==='sale'&&!combined)await writeFile('/tmp/sale-all-products-review.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
  console.log('PASS: all eight products without pagination',height,action,combined?'combined':'standalone');
 }
}finally{socket.close();}
