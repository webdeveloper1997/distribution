import {test,after} from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join,resolve} from 'node:path';import {createRequire} from 'node:module';import {build} from 'esbuild';
const require=createRequire(import.meta.url),directory=await mkdtemp(join(tmpdir(),'expense-review-'));after(()=>rm(directory,{recursive:true,force:true}));
const stores=new Map();let active='',cursor=0;globalThis.__reviewHooks={state(initial){const slots=stores.get(active);const i=cursor++;if(!(i in slots))slots[i]=initial;return[slots[i],value=>{slots[i]=value;}];},ref(initial){const slots=stores.get(active),i=cursor++;if(!(i in slots))slots[i]={current:initial};return slots[i];}};
const requests=[];globalThis.__expenseReviewRequests=requests;
await build({stdin:{contents:"export {ExpenseReviewActions} from './app/expenses';",resolveDir:process.cwd(),loader:'tsx'},bundle:true,platform:'node',format:'esm',jsx:'automatic',outfile:join(directory,'review.mjs'),plugins:[{name:'isolated-review-controls',setup(b){
 b.onResolve({filter:/^react$/},args=>args.importer===resolve('app/expenses.tsx')?{path:'hooks',namespace:'fixture'}:{path:require.resolve(args.path),external:true});
 b.onResolve({filter:/^(react\/.*|lucide-react)$/},args=>({path:require.resolve(args.path),external:true}));
 b.onResolve({filter:/auth-gate$/},()=>({path:'auth',namespace:'fixture'}));b.onResolve({filter:/expense-writes$/},()=>({path:'writes',namespace:'fixture'}));
 b.onResolve({filter:/^(?:firebase\/firestore|@\/lib\/firebase|@\/lib\/firestore|\.\/firebase)$/},()=>({path:resolve('tests/firestore-double.ts')}));
 b.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({loader:'js',contents:path==='hooks'?`export const useState=globalThis.__reviewHooks.state,useRef=globalThis.__reviewHooks.ref;export function useEffect(){}`:path==='auth'?`export function useAccount(){return {profile:{uid:'admin',role:'admin'},scope:'isolated'};}`:`export function reviewExpense(db,uid,expense,decision){return new Promise((resolve,reject)=>globalThis.__expenseReviewRequests.push({id:expense.id,decision,resolve,reject}));}export function writeExpense(){}export function submitStaffExpense(){}export function saveExpenseCategory(){}`}));
}}]});
const {ExpenseReviewActions}=await import(join(directory,'review.mjs'));
const messages=[];function render(id){active=id;cursor=0;if(!stores.has(id))stores.set(id,[]);const tree=ExpenseReviewActions({expense:{id,status:'pending',createdBy:'staff'},loaded:true,onEdit:()=>{},onMessage:m=>messages.push(m)}),buttons=[];function visit(node){if(!node)return;if(Array.isArray(node)){node.forEach(visit);return;}if(typeof node==='object'){if(node.type==='button')buttons.push(node);visit(node.props?.children);}}visit(tree);return buttons;}
const label=b=>b.props.children;
test('verifying one expense disables only that Verify button, independent of other expense rows',async()=>{
 const first=render('one'),pending=first.find(b=>label(b)==='Verify expense').props.onClick();assert.equal(requests.length,1);
 const updated=render('one');assert.equal(updated.find(b=>label(b)==='Verifying…').props.disabled,true);assert.equal(updated.find(b=>label(b)==='Edit').props.disabled,undefined);assert.equal(updated.find(b=>label(b)==='Cancel').props.disabled,false);
 for(const id of ['two','three'])for(const button of render(id))assert.ok(!button.props.disabled,id+' '+label(button));
 const second=render('two').find(b=>label(b)==='Verify expense').props.onClick();assert.equal(requests.length,2);assert.equal(render('two').find(b=>label(b)==='Verifying…').props.disabled,true);
 await render('one').find(b=>label(b)==='Verifying…').props.onClick();assert.equal(requests.length,2,'repeated click must not submit twice');
 requests[0].resolve();await pending;assert.equal(render('one').find(b=>label(b)==='Verify expense').props.disabled,false);assert.equal(render('two').find(b=>label(b)==='Verifying…').props.disabled,true);
 requests[1].reject(Error('Fixture failure'));await second;assert.equal(render('two').find(b=>label(b)==='Verify expense').props.disabled,false);assert.ok(messages.includes('Fixture failure'));
});
