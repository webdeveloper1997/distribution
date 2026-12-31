import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compactRules} from '../scripts/compact-firestore-rules.mjs';
test('large rule sets use collision-free two-character aliases and retain exact inverse verification',()=>{
 const source=Array.from({length:240},(_,i)=>`function validator${i}(value) { return value == ${i}; }`).join('\n');
 const result=compactRules(source),names=[...result.source.matchAll(/function (\w+)\(/g)].map(m=>m[1]);
 assert.equal(names.length,240);assert.equal(new Set(names).size,240);assert.ok(names.every(name=>/^[a-z][0-9]$/.test(name)));
});
test('deployment aliases preserve comments, strings, fields and wildcard namespaces',()=>{
 const source=`// member() remains in this comment\nfunction member(value) { return value.member == 'member()' && request.auth != null; }\nfunction helper(r0) { return member(r0) && r0.member(); }\nmatch /retailers/{uid} { allow read: if helper(resource.data); }`;
 const result=compactRules(source);assert.equal(result.functions,2);assert.ok(!result.source.includes('function member('));assert.ok(result.source.includes('// member() remains in this comment'));assert.ok(result.source.includes("value.member == 'member()'"));assert.ok(result.source.includes('r0.member()'));assert.ok(result.source.includes('match /retailers/{uid}'));assert.deepEqual(compactRules(source),result);
});
test('real production and isolated-workspace rules pass exact inverse-renaming verification',async()=>{
 const source=await readFile(new URL('../firestore.rules',import.meta.url),'utf8'),result=compactRules(source);assert.ok(result.functions>100);assert.ok(result.source.length<source.length);assert.equal((result.source.match(/allow /g)??[]).length,(source.match(/allow /g)??[]).length);assert.ok(result.source.includes('/databases/$(database)/documents/testWorkspaces/$(owner)/runs/$(run)/'));
});
test('request context helpers preserve document paths and field names',()=>{
 const text=`match /databases/{database}/documents {
  // request.resource.data
  function example(d) { return request.resource.data == resource.data && d.resource.data == 'request.auth.uid' && request.auth.uid == get(/databases/$(database)/documents/users/$(request.auth.uid)).data.owner; }
 }`;
 const compact=compactRules(text).source;
 assert.ok(compact.includes('// request.resource.data'));
 assert.ok(compact.includes("d.resource.data == 'request.auth.uid'"));
 assert.ok(compact.includes('/users/$(request.auth.uid)'));
 assert.ok(compact.includes('N() == O()'));
});

test('field and default hoisting preserve values, missing optional fields and literal strings',()=>{
 const source="match /databases/{database}/documents {\n // BEGIN GENERATED TEST WORKSPACE RULES\n function calculate(data) { return ["+Array(12).fill('data.createdAt').join(',')+",'data.createdAt',"+Array(7).fill("data.get('balance',0)").join(',')+"]; }\n }";
 const result=compactRules(source).source;
 const functions=[...result.matchAll(/function (\w+)\([^)]*\) \{[^{}]*\}/g)];
 const calculator=functions.find(match=>match[0].includes('return ['));assert.ok(calculator);const calculate=calculator[1];
 const evaluate=new Function('input',functions.map(match=>match[0]).join('\n')+'\nreturn '+calculate+'(input);');
 for(const balance of [undefined,0,25]){
  const input={createdAt:75,...(balance===undefined?{}:{balance}),get(key,fallback){return key in this?this[key]:fallback;}};
  assert.deepEqual(evaluate(input),[...Array(12).fill(75),'data.createdAt',...Array(7).fill(balance??0)]);
 }
});
