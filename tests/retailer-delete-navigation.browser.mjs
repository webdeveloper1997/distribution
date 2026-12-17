// Use node scripts/mobile-ui-preview.mjs --real-navigation, serve its output on
// localhost:3011, and an isolated Chrome CDP session on port 19224.
// Synthetic data only. No production Firebase connections.
import assert from 'node:assert/strict';
const tabs=await (await fetch('http://127.0.0.1:19224/json')).json(),socket=new WebSocket(tabs.find(t=>t.type==='page'&&(t.url==='about:blank'||t.url.startsWith('http://127.0.0.1:3011'))).webSocketDebuggerUrl);await new Promise(r=>socket.addEventListener('open',r,{once:true}));let id=0;const pending=new Map();socket.addEventListener('message',event=>{const m=JSON.parse(event.data);if(pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}});
function send(method,params={}){return new Promise((resolve,reject)=>{const n=++id;pending.set(n,{resolve,reject});const timeout=setTimeout(()=>{if(pending.delete(n))reject(Error('Browser request timed out: '+method));},10000);timeout.unref();socket.send(JSON.stringify({id:n,method,params}));});}
async function evaluate(expression){const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;}
async function until(expression){const end=Date.now()+30000;while(Date.now()<end){try{if(await evaluate('Boolean('+expression+')'))return;}catch{}await new Promise(r=>setTimeout(r,200));}throw Error('Timed out: '+expression+'\n'+await evaluate('document.body.innerText'));}
async function click(text){console.log('Click:',text);await evaluate(`(()=>{const dialogs=[...document.querySelectorAll('[role=dialog]')],root=dialogs.at(-1)??document;const e=[...root.querySelectorAll('button,a')].find(x=>x.textContent.trim()===${JSON.stringify(text)});if(!e)throw Error('Missing '+${JSON.stringify(text)});e.click();})()`);}


async function go(screen,role='admin',width=390,height=844){await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});await send('Page.navigate',{url:'http://127.0.0.1:3011/?screen='+screen+'&role='+role});await until(`document.documentElement.dataset.mobileCase===${JSON.stringify(role+':'+screen)} && !!document.querySelector('main')`);await until("document.querySelector('#root')?.textContent.length>20");}

async function openRetailer(){
 await until("document.querySelector('.retailer-main')");
 await evaluate("document.querySelector('.retailer-main').click()");
 await until("document.querySelector('.detail-sheet')");
}
async function icon(label){await evaluate("document.querySelector('button[aria-label="+JSON.stringify(label)+"]').click()");}
async function requestDelete(){
 await icon('More account actions');await until("document.querySelector('.account-tool-list')");
 await click('Delete retailer');await until("document.querySelector('#delete-retailer-title')");
}
for(const role of ['admin']){
 await send('Page.navigate',{url:'about:blank'});
 await go('retailers',role,390);
 await openRetailer();const first=await evaluate("history.state.recoveryNavigation.screen.selected");
 await requestDelete();
 assert.equal(await evaluate("document.querySelector('.delete-button').disabled"),true);
 await evaluate("const field=document.querySelector('#delete-retailer-title').closest('section').querySelector('select');field.value='no';field.dispatchEvent(new Event('change',{bubbles:true}))");
 await click('Delete retailer');
 await until("!document.querySelector('.detail-sheet')&&!document.querySelector('#delete-retailer-title')");
 assert.equal(await evaluate("!!globalThis.__qaStore.retailers.find(r=>r.id==="+JSON.stringify(first)+").deletedAt"),true);
 assert.equal(await evaluate("history.state.recoveryNavigation.screen.deletingRetailer"),false);
 await openRetailer();assert.equal(await evaluate("!!document.querySelector('#delete-retailer-title')"),false);
 await icon('Close retailer');await until("!document.querySelector('.detail-sheet')");
 // A cancelled delete also returns to a normal account.
 await openRetailer();await requestDelete();await click('Cancel');await until("!document.querySelector('#delete-retailer-title')");
 await icon('Close retailer');await until("!document.querySelector('.detail-sheet')");
 // Restore the exact stale home state left by the old release.
 await evaluate("history.replaceState({...history.state,recoveryNavigation:{...history.state.recoveryNavigation,screen:{...history.state.recoveryNavigation.screen,selected:null,deletingRetailer:true}}},'')");
 await send('Page.reload');await until("document.querySelector('.retailer-main')");
 await openRetailer();assert.equal(await evaluate("!!document.querySelector('#delete-retailer-title')"),false);
 // Reloading while a delete confirmation is open must not reopen it.
 await requestDelete();await send('Page.reload');
 await until("document.querySelector('.detail-sheet')");
 assert.equal(await evaluate("!!document.querySelector('#delete-retailer-title')"),false);
 assert(await evaluate("document.documentElement.scrollWidth<=innerWidth+2"));
 console.log('Passed delete, reopen, single Back, cancel and stale-session recovery',role);
}
socket.close();
