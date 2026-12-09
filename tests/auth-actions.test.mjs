import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
const folder=await mkdtemp(join(tmpdir(),'recovery-auth-actions-'));
after(()=>rm(folder,{recursive:true,force:true}));
await build({entryPoints:['tests/auth-actions.fixture.ts'],outfile:join(folder,'fixture.mjs'),bundle:true,platform:'node',format:'esm',plugins:[{name:'auth-test-adapter',setup(b){b.onResolve({filter:/^firebase\/(auth|firestore)$|^\.\/firebase$/},()=>({path:resolve('tests/auth-actions-double.ts')}));}}]});
const {state,reset,signInAccount,signOutAccount}=await import(join(folder,'fixture.mjs'));
const original=Object.getOwnPropertyDescriptor(globalThis,'navigator');
function online(value){Object.defineProperty(globalThis,'navigator',{value:{onLine:value},configurable:true});}
after(()=>{if(original)Object.defineProperty(globalThis,'navigator',original);else delete globalThis.navigator;});
test('login persists identity only after approval and normalizes the email',async()=>{reset();await signInAccount(' Admin@Example.Test ','test-password');assert.equal(state.persistence,true);assert.equal(state.selected,'app-admin@example.test');assert.deepEqual(state.signedOut,[]);});
test('unapproved, inactive and unknown-role accounts never become the selected session',async()=>{for(const profile of [null,{name:'Admin',email:'a@example.test',role:'admin',active:false},{name:'Driver',email:'d@example.test',role:'driver',active:true}]){reset();state.profile=profile;await assert.rejects(signInAccount('a@example.test','password'),e=>e.code==='auth/account-not-approved');assert.equal(state.selected,null);assert.deepEqual(state.signedOut,['sign-in']);}});
test('invalid credentials never select a session',async()=>{reset();state.signInError=Object.assign(Error('invalid'),{code:'auth/invalid-credential'});await assert.rejects(signInAccount('a@example.test','wrong'));assert.equal(state.selected,null);});
test('offline sign-out with pending writes keeps the account signed in',async()=>{reset();online(false);state.pending=true;await assert.rejects(signOutAccount(),/pending changes/);assert.deepEqual(state.signedOut,[]);});
test('offline sign-out with no pending changes succeeds without a network wait',async()=>{reset();online(false);await signOutAccount();assert.deepEqual(state.signedOut,['current']);assert.equal(state.waited,false);assert.equal(state.selected,null);});
test('online sign-out waits for queued writes before ending the session',async()=>{reset();online(true);await signOutAccount();assert.equal(state.waited,true);assert.deepEqual(state.signedOut,['current']);});

test('renamed login reauthenticates the original SDK app to retain its offline queue',async()=>{reset();state.profile={name:'Tajammul',email:'tajammul@example.test',role:'salesman',active:true,cacheEmail:'salesman@example.test'};await signInAccount('tajammul@example.test','new-test-password');assert.equal(state.selected,'app-salesman@example.test');assert.deepEqual(state.logins,[{app:'app-tajammul@example.test',email:'tajammul@example.test'},{app:'app-salesman@example.test',email:'tajammul@example.test'}]);assert.deepEqual(state.signedOut,['sign-in']);});
