// Isolated mobile UI regression. Requires Playwright and /usr/bin/chromium.
// Fake Firestore only; never connects to production.
import assert from 'node:assert/strict';
import {mkdtemp,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createServer} from 'node:http';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const directory=await mkdtemp(join(tmpdir(),'partial-receipt-ui-'));
await build({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
 import React from 'react';import {createRoot} from 'react-dom/client';import {useDSRCashCards} from './app/dsr-cash-inbox';
 globalThis.__qaStore={dsrCashRequests:[{id:'request',date:'2026-12-22',staffId:'staff',staffName:'Tajammul',amount:14940000,reportVersion:1,status:'pending',approvedAt:'2026-12-22T17:31:06Z'}],staffCashAccounts:[{id:'staff',balance:14940000,pending:0,handoverReserved:0}],cashAccounts:[{id:'cash',balance:0,pending:0}],entries:[{id:'source',date:'2026-12-22',createdBy:'staff',retailerId:'retailer',type:'recovery',paymentAccount:'cash',cashCustody:'staff',amount:14940000,status:'approved',createdAt:'2026-12-22T10:00:00Z'}],expenses:[],staffCashTransfers:[],cashHandovers:[],cashMovements:[]};
 function Fixture(){const data=useDSRCashCards(true);return <><h1>Cash handovers</h1>{data.feedback}<div className="staff-transfer-list">{data.cards.map(r=><React.Fragment key={r.id}>{r.card}</React.Fragment>)}</div></>;}
 createRoot(document.getElementById('root')).render(<Fixture/>);
 `},bundle:true,platform:'browser',format:'esm',jsx:'automatic',outfile:join(directory,'fixture.js'),plugins:[{name:'isolated-firestore',setup(b){
 b.onResolve({filter:/auth-gate$/},()=>({path:'auth',namespace:'fixture'}));
 b.onLoad({filter:/.*/,namespace:'fixture'},()=>({loader:'js',contents:`export function useAccount(){return {profile:{uid:'admin',name:'Muhammad',role:'admin',active:true},scope:'isolated',offline:false};}`}));
 b.onResolve({filter:/^(?:firebase\/firestore|@\/lib\/(?:firebase|firestore)|\.\/(?:firebase|firestore))$/},()=>({path:resolve('tests/firestore-double.ts')}));
 }}]});
const globals=await readFile('app/globals.css','utf8'),local=await readFile(join(directory,'fixture.css'),'utf8');
const server=createServer(async(req,res)=>{try{if(req.url==='/fixture.js'){res.setHeader('Content-Type','text/javascript');res.end(await readFile(join(directory,'fixture.js')));}else if(req.url==='/style.css'){res.setHeader('Content-Type','text/css');res.end(globals+'\n'+local);}else{res.setHeader('Content-Type','text/html');res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><div class="app-shell"><main id="root"></main></div><script type="module" src="/fixture.js"></script>');}}catch(e){res.statusCode=500;res.end(String(e));}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const page=await browser.newPage({viewport:{width:360,height:800},deviceScaleFactor:1,isMobile:true,hasTouch:true});
 await page.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
 await page.goto(origin);await page.getByRole('button',{name:'Record partial receipt'}).click();
 await page.getByLabel('Amount received (Rs)').fill('140900');await page.getByText('Rs 8,500',{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.screenshot({path:'/tmp/partial-receipt-mobile.png',fullPage:true});
 await page.getByRole('button',{name:'Save receipt'}).click();await page.getByText('Partially received',{exact:true}).waitFor();
 assert.equal(await page.locator('dd').nth(0).innerText(),'Rs 149,400');assert.equal(await page.locator('dd').nth(1).innerText(),'Rs 140,900');assert.equal(await page.locator('dd').nth(2).innerText(),'Rs 8,500');
 assert.equal(await page.evaluate(()=>globalThis.__qaStore.cashAccounts[0].balance),14090000);assert.equal(await page.evaluate(()=>globalThis.__qaStore.staffCashAccounts[0].balance),850000);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.screenshot({path:'/tmp/partial-receipt-card-mobile.png',fullPage:true});
 console.log('PASS: 360px receipt popup, remaining preview, partial receipt card and cash conservation.');
}finally{await browser.close();await new Promise(r=>server.close(r));}
