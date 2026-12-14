import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compactRules} from '../scripts/compact-firestore-rules.mjs';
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
