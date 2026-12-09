export const state={userId:'admin' as string|null,profile:{email:'admin@example.test',name:'Admin',role:'admin',active:true} as Record<string,unknown>|null,pending:false,persistence:false,signedOut:[] as string[],selected:null as string|null,signInError:undefined as unknown,waited:false,logins:[] as {app:string;email:string}[]};
export const auth={name:'current',get currentUser(){return state.userId?{uid:state.userId}:null;}};
export const db={};
export const browserLocalPersistence={type:'LOCAL'};
export async function setPersistence(_auth:unknown,value:unknown){state.persistence=value===browserLocalPersistence;}
export function firebaseForAccount(email:string){return {app:{name:'app-'+email},auth:{name:'sign-in',appName:'app-'+email},db:{}};}
export function rememberAccount(value:string|null){state.selected=value;}
export async function signInWithEmailAndPassword(_auth:any,_email:string,_password:string){state.logins.push({app:_auth.appName,email:_email});if(state.signInError)throw state.signInError;return {user:{uid:'admin'}};}
export async function signOut(value:{name:string}){state.signedOut.push(value.name);}
export const doc=(_db:unknown,collection:string,id:string)=>({collection,id});
export const collection=(_db:unknown,name:string)=>({name});
export async function getDocFromServer(){return {data:()=>state.profile};}
export async function getDocsFromCache(){return {metadata:{hasPendingWrites:state.pending},docs:[]};}
export async function waitForPendingWrites(){state.waited=true;}
export function reset(){Object.assign(state,{userId:'admin',profile:{email:'admin@example.test',name:'Admin',role:'admin',active:true},pending:false,persistence:false,signedOut:[],selected:null,signInError:undefined,waited:false,logins:[]});}
