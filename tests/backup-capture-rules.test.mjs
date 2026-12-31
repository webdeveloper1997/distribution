import {test} from 'node:test';
import assert from 'node:assert/strict';
import {captureRules,combineCaptureWrites} from '../scripts/backup-capture-rules.mjs';
const header="function currentProfile() { return get(/databases/$(database)/documents/users/$(request.auth.uid)).data; }";
test('capture transform preserves initial string literals and semicolons in literals/comments',()=>{
 const source=header+"\n match /a/{id} {allow create: if 'kind' in request.resource.data && request.resource.data.note == 'a;b'; // trailing ;\n allow read: if true;}";
 const transformed=captureRules(source);
 assert.ok(transformed.includes("if ('kind' in request.resource.data && request.resource.data.note == 'a;b') && backupCaptured();"));
 assert.ok(transformed.includes('allow read: if true;'));
});
test('capture transform never changes a quoted allow statement',()=>{
 const source=header+"\nfunction note() {return 'allow create: if true;';} match /a/{id} {allow delete: if true;}";
 const transformed=captureRules(source);
 assert.ok(transformed.includes("return 'allow create: if true;';"));
 assert.ok(transformed.includes('allow delete: if (true) && backupCaptured();'));
});

test('entry authorizers cache request data without changing literal strings or other predicates',()=>{
 const source=header+"\n match /entries/{id} {allow create: if financialEntryCreate(request.resource.data,id) && request.resource.data.note == 'request.resource.data';}";
 const transformed=captureRules(source);
 assert.ok(transformed.includes("financialEntryCreate(captureData,id) && captureData.note == 'request.resource.data'"));
 assert.match(transformed,/allow create: if \(backupEntryAuthorization\d+\(request\.resource\.data\)\) && backupCaptured\(\);/);
});

test('combined methods preserve every authorization outcome and a single capture requirement',()=>{
 const source="match /a/{id} {allow create: if (first) && backupCaptured(); allow update: if (update) && backupCaptured(); allow create: if (second) && backupCaptured(); allow read: if publicRead;}";
 const result=combineCaptureWrites(source),match=result.match(/allow create,update: if ([\s\S]*?);/);
 assert.ok(match);assert.ok(result.includes('allow read: if publicRead;'));
 const evaluate=new Function('request','first','second','update','backupCaptured','return '+match[1]);
 for(const method of ['create','update'])for(const first of [false,true])for(const second of [false,true])for(const update of [false,true])for(const captured of [false,true]){
  assert.equal(evaluate({method},first,second,update,()=>captured),(method==='create'?(first||second):update)&&captured);
 }
});
test('capture consolidation keeps separate match namespaces and metadata predicates separate',()=>{
 const source="match /a/{id} {allow create: if (a) && backupCaptured();} match /b/{id} {allow create: if (b) && backupCaptured(); allow update: if metadata;}";
 assert.equal(combineCaptureWrites(source),source);
});
