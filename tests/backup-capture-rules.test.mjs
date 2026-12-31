import {test} from 'node:test';
import assert from 'node:assert/strict';
import {captureRules} from '../scripts/backup-capture-rules.mjs';
const header="function currentProfile() { return get(/databases/$(database)/documents/users/$(request.auth.uid)).data; }";
test('capture transform preserves initial string literals and semicolons in literals/comments',()=>{
 const source=header+"\n match /a/{id} {allow create: if 'kind' in request.resource.data && request.resource.data.note == 'a;b'; // trailing ;\n allow read: if true;}";
 const transformed=captureRules(source);
 assert.ok(transformed.includes("if ('kind' in request.resource.data && request.resource.data.note == 'a;b') ? backupCaptured() : false;"));
 assert.ok(transformed.includes('allow read: if true;'));
});
test('capture transform never changes a quoted allow statement',()=>{
 const source=header+"\nfunction note() {return 'allow create: if true;';} match /a/{id} {allow delete: if true;}";
 const transformed=captureRules(source);
 assert.ok(transformed.includes("return 'allow create: if true;';"));
 assert.ok(transformed.includes('allow delete: if (true) ? backupCaptured() : false;'));
});

test('entry authorizers cache request data without changing literal strings or other predicates',()=>{
 const source=header+"\n match /entries/{id} {allow create: if financialEntryCreate(request.resource.data,id) && request.resource.data.note == 'request.resource.data';}";
 const transformed=captureRules(source);
 assert.ok(transformed.includes("financialEntryCreate(captureData,id) && captureData.note == 'request.resource.data'"));
 assert.match(transformed,/allow create: if \(backupEntryAuthorization\d+\(request\.resource\.data\)\) \? backupCaptured\(\) : false;/);
});
