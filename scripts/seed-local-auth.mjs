import {pathToFileURL} from 'node:url';
export const localProject='demo-recovery';
export const localAccounts=[{email:'admin@example.test',password:'LocalTest123!',name:'Admin',role:'admin'},{email:'salesman@example.test',password:'LocalTest123!',name:'Tajammul',role:'salesman'},{email:'hassan@example.test',password:'LocalTest123!',name:'Hassan',role:'zic-salesperson'},{email:'tariq@example.test',password:'LocalTest123!',name:'Tariq',role:'salesman'},{email:'accountant@example.test',password:'LocalTest123!',name:'Imran',role:'accountant'}];
const authRoot='http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1';
const firestoreRoot=`http://127.0.0.1:18080/v1/projects/${localProject}/databases/(default)/documents`;
async function request(url,method='GET',body){const response=await fetch(url,{method,headers:{'Content-Type':'application/json',Authorization:'Bearer owner'},...(body?{body:JSON.stringify(body)}:{})});const data=await response.json();if(!response.ok)throw Object.assign(Error(data.error?.message||`HTTP ${response.status}`),{status:response.status});return data;}
export function fields(data){
 const value=v=>v===null?{nullValue:null}:typeof v==='string'?{stringValue:v}:typeof v==='boolean'?{booleanValue:v}:typeof v==='number'?{integerValue:String(v)}:Array.isArray(v)?{arrayValue:{values:v.map(value)}}:{mapValue:{fields:fields(v)}};
 return Object.fromEntries(Object.entries(data).map(([key,v])=>[key,value(v)]));
}
async function createDocument(collection,id,data){
 try{await request(`${firestoreRoot}/${collection}/${id}`);return false;}catch(error){if(error.status!==404)throw error;}
 await request(firestoreRoot+':commit','POST',{writes:[{update:{name:`projects/${localProject}/databases/(default)/documents/${collection}/${id}`,fields:fields(data)},currentDocument:{exists:false}}]});return true;
}
export async function seedLocalAccounts(){
 const seeded=[];
 for(const account of localAccounts){
  let result;const body={email:account.email,password:account.password,returnSecureToken:true};
  try{result=await request(authRoot+'/accounts:signUp?key=local-emulator','POST',body);}catch(error){if(!error.message.includes('EMAIL_EXISTS'))throw error;result=await request(authRoot+'/accounts:signInWithPassword?key=local-emulator','POST',body);}
  await request(firestoreRoot+'/users/'+result.localId,'PATCH',{fields:fields({email:account.email,name:account.name,role:account.role,active:true})});await createDocument('staffDirectory',result.localId,{name:account.name,role:account.role});seeded.push({...account,uid:result.localId});
 }
 const asOf=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Karachi',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 for(const [id,name,area,opening] of [['local-aabpara','Demo Aabpara Autos','Aabpara',[100000,0,0,0]],['local-pwd','Demo Pwd Autos','Pwd',[0,200000,0,0]],['local-khanna','Demo Khanna Autos','Khanna Road',[0,0,0,300000]]])await createDocument('retailers',id,{name,area,opening,asOf,phone:'',location:'',notes:'Local testing account',source:'manual'});
 return seeded;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){seedLocalAccounts().then(()=>console.log('Local Admin, Tajammul, Hassan and Tariq accounts are ready. Password for all: LocalTest123!')).catch(error=>{console.error(error);process.exitCode=1;});}
