// Isolated Firestore adapter for query/read-budget and browser regression tests.
// It has no network implementation and cannot access the production database.
type Row={id:string;[key:string]:any};
type Ref={name:string;id?:string;constraints?:any[]};
const env=globalThis as any;
export const db={};
export function isScopedTestDatabase(){return false;}
export function requireUserId(){if(!state.userId)throw Error('Sign in before saving changes.');return state.userId;}
export const state={collections:{} as Record<string,Row[]>,reads:[] as {name:string;size:number;constraints:any[]}[],subscriptions:[] as Ref[],pending:false,failNext:false,userId:'qa-admin' as string|null,beforeRead:undefined as undefined|(()=>Promise<void>)};
const listeners=new Set<{ref:Ref;fn:(snapshot:any)=>void}>();
function store():Record<string,Row[]>{return env.__qaStore||state.collections;}
function rows(name:string){return store()[name]||[];}
function snapshotDoc(row:Row,ref:Ref){return {id:row.id,ref:{name:ref.name,id:row.id},metadata:{hasPendingWrites:state.pending,fromCache:false},exists:()=>true,data:()=>{const {id,...data}=structuredClone(row);return data;}};}
function compare(a:Row,b:Row,orders:any[]){for(const order of orders){const av=order.field==='__name__'?a.id:a[order.field],bv=order.field==='__name__'?b.id:b[order.field];const result=av<bv?-1:av>bv?1:0;if(result)return result*(order.direction==='desc'?-1:1);}return 0;}
function result(ref:Ref,fromCache=false):any{
 if(ref.id){const row=rows(ref.name).find(r=>r.id===ref.id);return row?snapshotDoc(row,ref):{id:ref.id,exists:()=>false,data:()=>undefined,metadata:{fromCache,hasPendingWrites:state.pending}};}
 const constraints=ref.constraints||[];let found=rows(ref.name).filter(row=>constraints.filter(c=>c.kind==='where'||c.kind==='or'||c.kind==='and').every(function matches(c:any):boolean{return c.kind==='or'?c.filters.some(matches):c.kind==='and'?c.filters.every(matches):c.operator==='<'?row[c.field]<c.value:c.operator==='>='?row[c.field]>=c.value:c.operator==='<='?row[c.field]<=c.value:c.operator==='=='?(c.field==='__name__'?row.id:row[c.field])===c.value:c.operator==='in'?c.value.includes(c.field==='__name__'?row.id:row[c.field]):c.operator==='array-contains'?(row[c.field]||[]).includes(c.value):c.operator==='array-contains-any'?(row[c.field]||[]).some((value:unknown)=>c.value.includes(value)):false;}));
 const orders=constraints.filter(c=>c.kind==='order');if(!orders.some(c=>c.field==='__name__'))orders.push({field:'__name__',direction:orders.at(-1)?.direction||'asc'});
 found=found.filter(row=>orders.every(c=>c.field==='__name__'||row[c.field]!==undefined)).sort((a,b)=>compare(a,b,orders));
 const cursor=constraints.find(c=>c.kind==='cursor');if(cursor){const row={...cursor.value.data(),id:cursor.value.id};found=found.filter(r=>compare(r,row,orders)>0);}
 const max=constraints.find(c=>c.kind==='limit');if(max)found=found.slice(0,max.value);
 const docs=found.map(r=>snapshotDoc(r,ref));return {docs,size:docs.length,empty:!docs.length,metadata:{fromCache,hasPendingWrites:state.pending}};
}
export function collection(_db:unknown,name:string):Ref{return {name};}
export function doc(a:any,b?:string,c?:string):Ref{return c?{name:b!,id:c}:{name:a.name,id:crypto.randomUUID()};}
export const documentId=()=>'__name__';
export const orderBy=(field:string,direction='asc')=>({kind:'order',field,direction});
export const where=(field:string,operator:string,value:unknown)=>({kind:'where',field,operator,value});
export const or=(...filters:any[])=>({kind:'or',filters});
export const and=(...filters:any[])=>({kind:'and',filters});
export const limit=(value:number)=>({kind:'limit',value});
export const startAfter=(value:any)=>({kind:'cursor',value});
export const query=(ref:Ref,...constraints:any[]):Ref=>({...ref,constraints});
async function get(ref:Ref,cache=false){if(!cache){if(state.beforeRead){const before=state.beforeRead;state.beforeRead=undefined;await before();}if(state.failNext){state.failNext=false;throw Error('Simulated network failure');}}const value=result(ref,cache);if(!cache)state.reads.push({name:ref.name,size:value.size??(value.exists()?1:0),constraints:ref.constraints||[]});return value;}
export const getDoc=(ref:Ref)=>get(ref);
export const getDocFromServer=(ref:Ref)=>get(ref);
export const getDocs=(ref:Ref)=>get(ref);
export const getDocsFromServer=(ref:Ref)=>get(ref);
export const getDocFromCache=(ref:Ref)=>get(ref,true);
export const getDocsFromCache=(ref:Ref)=>get(ref,true);
export const waitForPendingWrites=async()=>{};
export function onSnapshot(ref:Ref,options:any,next?:any,_error?:any){const fn=typeof options==='function'?options:next;const listener={ref,fn};listeners.add(listener);state.subscriptions.push(ref);queueMicrotask(()=>{
  if(!listeners.has(listener))return;
  if(env.__qaFailSubscription===ref.name){
   delete env.__qaFailSubscription;listeners.delete(listener);
   const onError=typeof options==='function'?next:_error;
   onError?.(Object.assign(Error('Simulated listener failure'),{code:'unavailable'}));
   return;
  }
  fn(result(ref));
 });return()=>{listeners.delete(listener);};}
function emit(name:string){if(env.localStorage&&env.__qaStore)env.localStorage.setItem('qa-ledger',JSON.stringify(env.__qaStore));for(const {ref,fn} of listeners)if(ref.name===name)fn(result(ref));}
export const deleteField=()=>({__deleteField:true});
export const increment=(amount:number)=>({__increment:amount});
export const arrayUnion=(...values:unknown[])=>({__arrayUnion:values});
export async function addDoc(ref:Ref,data:any){const target=doc(ref);await setDoc(target,data);return target;}
function apply(ref:Ref,data:any,replace=false,allowCreate=false){const previous=rows(ref.name).find(row=>row.id===ref.id);data=Object.fromEntries(Object.entries(data).map(([key,value]:[string,any])=>[key,value&&typeof value==='object'&&'__increment' in value?(previous?.[key]??0)+value.__increment:value&&typeof value==='object'&&'__arrayUnion' in value?[...(previous?.[key]??[]),...value.__arrayUnion].filter((item,index,all)=>all.findIndex(other=>JSON.stringify(other)===JSON.stringify(item))===index):value]));const collection=store()[ref.name]||=[];const i=collection.findIndex(r=>r.id===ref.id);if(i<0){if(!replace&&!allowCreate)throw Error('Missing document');collection.push({...data,id:ref.id!});}else collection[i]=replace?{...data,id:ref.id!}:{...collection[i],...data};const saved=collection.find(row=>row.id===ref.id)!;for(const [key,value] of Object.entries(data))if(value&&typeof value==='object'&&'__deleteField' in value)delete saved[key];}
export async function setDoc(ref:Ref,data:any,options?:{merge?:boolean}){apply(ref,data,!options?.merge,true);emit(ref.name);}
export function serverTimestamp(){const millis=Date.now();return {seconds:Math.floor(millis/1000),nanoseconds:(millis%1000)*1e6+(timestampCounter++%1000)};}
let timestampCounter=0;
export async function updateDoc(ref:Ref,data:any){if(ref.name==='dailySalesReports'&&data.deleteAuthorizedAt){(env.__qaAuthorizeCalls||=[]).push(ref);if(env.__qaAuthorizeError)throw Error(env.__qaAuthorizeError);}apply(ref,data);emit(ref.name);}
export function writeBatch(){const operations:{ref:Ref;data:any;replace:boolean;create?:boolean}[]=[];return {set:(ref:Ref,data:any,options?:{merge?:boolean})=>operations.push({ref,data,replace:!options?.merge,create:true}),update:(ref:Ref,data:any)=>operations.push({ref,data,replace:false}),commit:async()=>{if(state.failNext){state.failNext=false;throw Error('Simulated write rejection');}for(const op of operations)apply(op.ref,op.data,op.replace,op.create);for(const name of new Set(operations.map(op=>op.ref.name)))emit(name);}};}
export async function runTransaction(_db:unknown,fn:any){const operations:{ref:Ref;data:any;replace:boolean;create?:boolean}[]=[];const value=await fn({get:async(ref:Ref)=>result(ref),set:(ref:Ref,data:any,options?:{merge?:boolean})=>operations.push({ref,data,replace:!options?.merge,create:true}),update:(ref:Ref,data:any)=>operations.push({ref,data,replace:false})});if(env.__qaTransactionDelay)await new Promise(resolve=>setTimeout(resolve,env.__qaTransactionDelay));if(state.failNext){state.failNext=false;throw Error('Simulated transaction rejection');}for(const op of operations)apply(op.ref,op.data,op.replace,op.create);for(const name of new Set(operations.map(op=>op.ref.name)))emit(name);return value;}
export async function deleteDoc(ref:Ref){(env.__qaDeleteCalls||=[]).push(ref);if(env.__qaDeleteError)throw Error(env.__qaDeleteError);store()[ref.name]=rows(ref.name).filter(row=>row.id!==ref.id);emit(ref.name);}
export function reset(){state.collections={};state.reads=[];state.subscriptions=[];state.pending=false;state.failNext=false;state.userId='qa-admin';state.beforeRead=undefined;listeners.clear();}

export const count=()=>({field:''});
export const sum=(field:string)=>({field});
export async function getAggregateFromServer(ref:Ref,spec:Record<string,{field:string}>){
 const {docs}=await get(ref);
 return {data:()=>Object.fromEntries(Object.entries(spec).map(([key,{field}])=>[key,
  field?docs.reduce((total:number,d:any)=>total+(Number(d.data()[field])||0),0):docs.length]))};
}
