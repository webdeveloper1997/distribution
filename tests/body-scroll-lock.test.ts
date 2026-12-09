import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {lockBodyScroll} from '../lib/body-scroll-lock';
function fixture(initial='',priority=''){
 const declarations=new Map<string,{value:string;priority:string}>();
 const style={getPropertyValue:(name:string)=>declarations.get(name)?.value??'',getPropertyPriority:(name:string)=>declarations.get(name)?.priority??'',setProperty:(name:string,value:string,priority='')=>{declarations.set(name,{value,priority});},removeProperty:(name:string)=>{const before=declarations.get(name)?.value??'';declarations.delete(name);return before;}};
 if(initial)style.setProperty('overflow',initial,priority);
 return {body:{style} as unknown as HTMLElement,style};
}
function permutations(items:number[]):number[][]{return items.length?items.flatMap((item,index)=>permutations(items.filter((_,i)=>i!==index)).map(rest=>[item,...rest])):[[]];}
test('overlapping dialogs stay locked until the last owner closes, in every close order',()=>{
 for(const order of permutations([0,1,2,3]))for(const initial of ['','auto','scroll','hidden']){
  const {body,style}=fixture(initial),release=Array.from({length:4},()=>lockBodyScroll(body));
  for(const [index,owner] of order.entries()){release[owner]();assert.equal(style.getPropertyValue('overflow'),index===3?initial:'hidden');}
 }
});
test('parent unmount followed by a replacement dialog and late child cleanup restores scrolling',()=>{
 const {body,style}=fixture(),parent=lockBodyScroll(body),child=lockBodyScroll(body);
 parent();const receipt=lockBodyScroll(body);child();assert.equal(style.getPropertyValue('overflow'),'hidden');receipt();assert.equal(style.getPropertyValue('overflow'),'');
});
test('strict remounts and duplicate stale cleanups cannot release another dialog lock',()=>{
 const {body,style}=fixture('auto'),first=lockBodyScroll(body);first();const second=lockBodyScroll(body);first();assert.equal(style.getPropertyValue('overflow'),'hidden');second();second();assert.equal(style.getPropertyValue('overflow'),'auto');
});
test('original overflow axes, priorities and unrelated styles survive dialog locking',()=>{
 const {body,style}=fixture('auto','important');style.setProperty('overflow-x','clip');style.setProperty('overflow-y','scroll','important');style.setProperty('color','red');
 const before=['overflow','overflow-x','overflow-y','color'].map(k=>[style.getPropertyValue(k),style.getPropertyPriority(k)]),release=lockBodyScroll(body);release();assert.deepEqual(['overflow','overflow-x','overflow-y','color'].map(k=>[style.getPropertyValue(k),style.getPropertyPriority(k)]),before);
});
test('separate document bodies never share lock ownership',()=>{
 const a=fixture(),b=fixture('scroll'),releaseA=lockBodyScroll(a.body),releaseB=lockBodyScroll(b.body);releaseA();assert.equal(a.style.getPropertyValue('overflow'),'');assert.equal(b.style.getPropertyValue('overflow'),'hidden');releaseB();assert.equal(b.style.getPropertyValue('overflow'),'scroll');
});
test('all app dialogs use shared scroll ownership rather than restoring individual overflow snapshots',async()=>{
 for(const name of await readdir(new URL('../app/',import.meta.url))){if(!name.endsWith('.tsx'))continue;const source=await readFile(new URL('../app/'+name,import.meta.url),'utf8');assert.doesNotMatch(source,/document\.body\.style\.overflow|document\.body\.style\.(?:setProperty|removeProperty)\(['"]overflow/,name);}
});
