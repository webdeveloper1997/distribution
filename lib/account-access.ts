export type AccountRole='admin'|'accountant'|'salesman'|'zic-salesperson';
export type AccountProfile={uid:string;email:string;name:string;role:AccountRole;active:true;cacheEmail?:string};
export function accountProfile(uid:string,value:unknown):AccountProfile|null{
 if(!value||typeof value!=='object')return null;
 const data=value as Record<string,unknown>;
 if(data.active!==true||!['admin','accountant','salesman','zic-salesperson'].includes(String(data.role))||typeof data.name!=='string'||!data.name.trim()||typeof data.email!=='string')return null;
 return {uid,email:data.email,name:data.name,role:data.role as AccountRole,active:true,...(typeof data.cacheEmail==='string'&&data.cacheEmail.trim()?{cacheEmail:normalizeEmail(data.cacheEmail)}:{})};
}
export function normalizeEmail(email:string){return email.trim().toLowerCase();}
export function accountAppName(project:string,email:string){return `recovery-${project}-account-${encodeURIComponent(normalizeEmail(email))}`;}
export function accountStorageScope(project:string,uid:string){if(!uid)throw Error('Sign in before opening saved account data.');return `${project}:${uid}`;}
export function accountStorageKey(scope:string,key:string){return `recovery:${encodeURIComponent(scope)}:${key}`;}
export function selectedAccountKey(project:string){return `recovery-selected-account:${project}`;}
export function authErrorMessage(error:unknown){
 const code=(error as {code?:string})?.code;
 if(['auth/invalid-credential','auth/invalid-login-credentials','auth/user-not-found','auth/wrong-password','auth/invalid-email'].includes(code||''))return 'Check your email and password, then try again.';
 if(code==='auth/network-request-failed')return 'Connect to the internet to sign in. A previously signed-in account can keep working offline.';
 if(code==='auth/too-many-requests')return 'Too many attempts. Please wait before trying again.';
 if(code==='auth/user-disabled')return 'This account is disabled. Contact the account owner.';
 if(code==='auth/operation-not-allowed')return 'Email/password sign-in has not been enabled for this Firebase project.';
 if(code==='auth/account-not-approved')return 'This account has not been approved. Contact the account owner.';
 return 'Could not sign in. Check your connection and try again.';
}

export function roleLabel(role:AccountRole){return role==='admin'?'Admin':role==='accountant'?'Accountant':role==='zic-salesperson'?'ZIC salesperson':'Salesman';}

// Business management is shared; staff connection activity remains owner-only.
export function hasAdminPermissions(role:unknown){return role==='admin'||role==='accountant';}
export function canViewAccountActivity(role:unknown){return role==='admin';}
