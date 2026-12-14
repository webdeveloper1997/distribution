'use client';
import {useEffect,useState} from 'react';
import {doc,getDocFromServer,onSnapshot,runTransaction,serverTimestamp} from './firestore';
import {db} from './firebase';
import {readAllPages} from './firestore-pages';
import {ledgerVersion} from './ledger-sync';
import {today,type Entry,type Retailer} from './ledger';
import {creditGradePolicy,reviewActiveRetailers,type CreditGradePublication,type CreditGradeReview} from './retailer-credit-grades';

export type CreditReviewRun={asOf:string;reviews:Record<string,CreditGradeReview>};
const publicationRef=()=>doc(db,'settings','retailerCreditGrades');
const runRef=(id:string)=>doc(db,'retailerCreditReviews',id);

export function useCreditPublication(scope:string){
 const [state,setState]=useState<{scope:string;publication?:CreditGradePublication;loaded:boolean;error:string}>();
 useEffect(()=>onSnapshot(publicationRef(),{includeMetadataChanges:true},snapshot=>{
  setState({scope,publication:snapshot.data() as CreditGradePublication|undefined,loaded:!snapshot.metadata.fromCache||snapshot.exists(),error:''});
 },()=>setState({scope,loaded:false,error:'Credit grades could not be loaded.'})),[scope]);
 return state?.scope===scope?state:{publication:undefined,loaded:false,error:''};
}

export async function readCreditReviewRun(id:string){
 return (await getDocFromServer(runRef(id))).data() as CreditReviewRun|undefined;
}

export async function refreshRetailerCredit(uid:string){
 const ref=publicationRef();
 const old=await getDocFromServer(ref);
 const before=await readAllPages('retailers');
 const entryDocs=await readAllPages('entries');
 const after=await readAllPages('retailers');
 const versions=(rows:typeof before)=>JSON.stringify(rows.map(row=>{
  const r=row.data();
  return [row.id,ledgerVersion(r.ledgerUpdatedAt),r.deletedAt??null,r.mergedInto??null,r.name,r.accountType??null,r.asOf,r.opening,r.mergeSourceIds??[]];
 }));
 if(versions(before)!==versions(after))throw Error('The ledger changed while grades were being calculated. Run the update again.');
 const directory=new Map(after.map(row=>[row.id,{...row.data(),id:row.id} as Retailer]));
 const entries=entryDocs.map(row=>({...row.data(),id:row.id} as Entry));
 const asOf=today();
 const result=reviewActiveRetailers(directory,entries,asOf);
 const reviews=Object.fromEntries(result.map(({id,...review})=>[id,review]));
 const grades=Object.fromEntries(result.map(row=>[row.id,row.grade]));
 const audit=doc(db,'retailerCreditReviews',crypto.randomUUID());
 await runTransaction(db,async transaction=>{
  const latest=await transaction.get(ref);
  if(latest.data()?.runId!==old.data()?.runId)throw Error('Another grade update finished. Review that result before refreshing again.');
  const stamp={asOf,policyVersion:creditGradePolicy,updatedBy:uid,updatedAt:serverTimestamp()};
  transaction.set(audit,{...stamp,reviews});
  transaction.set(ref,{...stamp,runId:audit.id,grades});
 });
 return {asOf,reviews};
}
