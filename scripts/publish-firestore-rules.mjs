// CI publishes only the default database rules accompanying the verified Hosting build.
import {readFile} from 'node:fs/promises';

if(process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_REF!=='refs/heads/main'||
   process.env.GITHUB_EVENT_NAME!=='push'||process.env.GITHUB_REPOSITORY!=='webdeveloper1997/distribution'){
 throw Error('Firestore rules must be published by the production GitHub workflow.');
}
const token=process.env.FIREBASE_DEPLOY_ACCESS_TOKEN;
if(!token)throw Error('The GitHub deployer did not supply a Google Cloud access token.');

const project='projects/credit-recovery-88d3b';
const release=project+'/releases/cloud.firestore';
const file={name:'firestore.deploy.rules',content:await readFile('firestore.deploy.rules','utf8')};
async function rules(path,method='GET',body){
 const response=await fetch('https://firebaserules.googleapis.com/v1/'+path,{
  method,
  headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},
  body:body?JSON.stringify(body):undefined,
  signal:AbortSignal.timeout(60000)
 });
 const data=await response.json();
 if(!response.ok)throw Error('Firebase Rules API '+response.status+' '+(data.error?.message??response.statusText));
 return data;
}
const current=await rules(release);
const live=await rules(current.rulesetName);
if(live.source?.files?.some(candidate=>candidate.name===file.name&&candidate.content===file.content)){
 console.log('The matching Firestore rules are already active.');
}else{
 const uploaded=await rules(project+'/rulesets','POST',{source:{files:[file]}});
 await rules(release,'PATCH',{release:{name:release,rulesetName:uploaded.name},updateMask:'rulesetName'});
 const verified=await rules(release);
 if(verified.rulesetName!==uploaded.name)throw Error('The uploaded Firestore ruleset is not active.');
 console.log('Active Firestore ruleset '+uploaded.name);
}
