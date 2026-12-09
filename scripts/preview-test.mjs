// Browser QA harness: substitutes a local Firestore test double. Never copied into out/.
import {build} from 'esbuild';import {mkdir,writeFile,readFile} from 'node:fs/promises';
await mkdir('/tmp/recovery-qa',{recursive:true});
const seed=JSON.parse(await readFile('data/retailers.json','utf8'));
const history=JSON.parse(await readFile('data/ledger-history-import.json','utf8'));
const mock=`
window.__qaStore=JSON.parse(localStorage.getItem('qa-ledger')||'null')||{retailers:${JSON.stringify(seed)},entries:[]};
window.__qaStore.dailySalesReports ||= [];
window.__qaStore.users ||= [{id:'qa-admin',name:'QA Admin',email:'qa@example.test',role:'admin',active:true}];
window.__qaStore.ledgerArchives=${JSON.stringify(history)};
${await readFile('tests/firestore-double.ts','utf8')}
`;
await build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import Home from './app/page';createRoot(document.getElementById('root')).render(<Home/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,outfile:'/tmp/recovery-qa/app.js',format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"development"'},plugins:[{name:'firebase-test-double',setup(b){b.onResolve({filter:/^\.\/test-workspace$/},()=>({path:'test-workspace-preview',namespace:'test-workspace-preview'}));b.onLoad({filter:/.*/,namespace:'test-workspace-preview'},()=>({contents:'export default function TestWorkspaceGate({children}){return children;}',loader:'jsx'}));b.onResolve({filter:/^\.\/auth-gate$/},()=>({path:'auth-preview',namespace:'auth-preview'}));b.onLoad({filter:/.*/,namespace:'auth-preview'},()=>({contents:`import React from 'react';export default function AuthGate({children}){return children;}export function AccountMenu(){return <span>QA Admin</span>;}export function useAccount(){return {profile:{uid:'qa-admin',name:'QA Admin',role:'admin'},scope:'qa:admin',signOut:async()=>{}};}`,loader:'jsx',resolveDir:process.cwd()}));b.onResolve({filter:/^(firebase\/firestore|@\/lib\/firebase|\.\/firebase)$/},()=>({path:'firebase-test-double',namespace:'qa'}));b.onLoad({filter:/.*/,namespace:'qa'},()=>({contents:mock,loader:'ts'}));b.onResolve({filter:/^@\/lib\/ledger$/},()=>({path:process.cwd()+'/lib/ledger.ts'}));}}]});
await writeFile('/tmp/recovery-qa/app.css',await readFile('app/globals.css'));
await writeFile('/tmp/recovery-qa/index.html','<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="app.css"></head><body><div id="root"></div><script src="app.js"></script></body></html>');
await writeFile('/tmp/recovery-qa/prior.html','<!doctype html><title>Before Recovery</title><a href="/">Open Recovery</a>');
console.log('Browser QA harness ready');
