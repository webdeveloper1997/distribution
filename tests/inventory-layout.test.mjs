import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const require=createRequire(import.meta.url),directory=await mkdtemp(join(tmpdir(),'inventory-layout-'));
after(()=>rm(directory,{recursive:true,force:true}));
await build({stdin:{contents:"export {default} from './app/inventory';export {ProvisionalInventory} from './lib/provisional-inventory';",resolveDir:process.cwd(),loader:'tsx'},bundle:true,platform:'node',format:'esm',jsx:'automatic',outfile:join(directory,'inventory.mjs'),plugins:[{name:'isolated-inventory',setup(b){
 b.onResolve({filter:/^(?:react(?:-dom)?(?:\/.*)?|lucide-react)$/},args=>({path:require.resolve(args.path),external:true}));
 b.onResolve({filter:/auth-gate$/},()=>({path:'auth',namespace:'fixture'}));
 b.onResolve({filter:/use-inventory$/},()=>({path:'inventory',namespace:'fixture'}));
 b.onResolve({filter:/^(firebase\/firestore|@\/lib\/firebase|\.\/firebase)$/},()=>({path:resolve('tests/firestore-double.ts')}));
 b.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({loader:'js',contents:path==='auth'?"export function useAccount(){return {profile:{role:globalThis.inventoryFixture.role},scope:'fixture'};}":"export function useInventory(){return globalThis.inventoryFixture.data;}"}));
}}]});
const {default:Inventory,ProvisionalInventory}=await import(join(directory,'inventory.mjs'));
function render(role='admin',count=1,entries=[]){globalThis.inventoryFixture={role,data:{loaded:true,error:'',saved:false,retry:()=>{},brands:[{id:role==='zic-salesperson'?'zic':'brand',name:'Example Brand',categoryId:'category'}],categories:[{id:'category',name:'Engine oils'}],products:Array.from({length:count},(_,i)=>({id:'p'+i,name:'Oil '+String(i).padStart(3,'0'),brandId:role==='zic-salesperson'?'zic':'brand',categoryId:'',kind:'fluid',volumeMl:946,piecesPerCarton:12,quantityPieces:25,costPaisa:12345,costBasis:'piece',inventoryVerified:i===0,reviewNote:'',source:null,version:1}))}};return renderToStaticMarkup(React.createElement(ProvisionalInventory,{entries,ready:true},React.createElement(Inventory)));}
test('inventory displays distinct brand, inherited category, litres, carton packaging and cost units',()=>{const html=render();for(const value of ['Example Brand','Engine oils','0.946 L / bottle','12 pieces / carton','25','2 cartons + 1 pieces','123.45 / piece','Verified inventory'])assert.ok(html.includes(value),value);assert.match(html,/Brands &amp; categories/);});
test('salespeople see stock details and filters but never prices or editing controls, even with a private-data fixture',()=>{for(const role of ['salesman','zic-salesperson']){const html=render(role);assert.match(html,/Example Brand/);assert.match(html,/0.946 L \/ bottle/);assert.match(html,/12 pieces \/ carton/);assert.match(html,/Read-only/);assert.match(html,/All categories/);assert.doesNotMatch(html,/123\.45|Rs |Brands &amp; categories|>Product<|View change history|Save product|Mark inventory verified|class="inventory-card" on/);assert.match(html,/<article class="inventory-card"/);}});
test('display pagination preserves the complete product and verification counts',()=>{const html=render('admin',30);assert.equal((html.match(/class="inventory-card"/g)||[]).length,24);assert.match(html,/30 products/);assert.match(html,/1 verified/);assert.match(html,/Show more products \(6 remaining\)/);});

test('both roles see the changed stock in red while pending and confirmed stock in green',()=>{
 const pending={id:'pending',type:'sale',status:'pending',date:'2026-11-29',createdAt:'now',items:[{productId:'p0',quantityPieces:2}]};
 for(const role of ['admin','salesman','zic-salesperson']){const red=render(role,1,[pending]);assert.match(red,/class="pending-balance">23 /);assert.match(red,/Pending verification · 2 pieces sold/);assert.doesNotMatch(red,/class="verified-balance">25 /);const green=render(role);assert.match(green,/class="verified-balance">25 /);assert.doesNotMatch(green,/Pending verification ·/);}
});

test('Hassan sees only ZIC products even when a broad former inventory cache reaches the screen',()=>{
 render('zic-salesperson');globalThis.inventoryFixture.data.brands.push({id:'s-oil',name:'S-Oil private brand',categoryId:''});globalThis.inventoryFixture.data.products.push({...globalThis.inventoryFixture.data.products[0],id:'hidden',brandId:'s-oil',name:'Hidden non-ZIC product'});const html=renderToStaticMarkup(React.createElement(ProvisionalInventory,{entries:[],ready:true},React.createElement(Inventory)));assert.match(html,/Oil 000/);assert.doesNotMatch(html,/Hidden non-ZIC product|S-Oil private brand/);
});

test('inventory valuation is manager-only and totals the full inventory beyond the visible page',()=>{for(const role of ['admin','accountant']){const html=render(role,30);assert.match(html,/Total inventory value/);assert.match(html,/92,587.5/);assert.match(html,/Value by brand/);}for(const role of ['salesman','zic-salesperson'])assert.doesNotMatch(render(role,30),/Inventory valuation|Total inventory value|Known inventory value|Value by brand|92,587.5/);});
