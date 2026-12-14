import {collection,doc,getDocFromServer,getDocsFromServer,query,where,runTransaction,serverTimestamp,type Firestore,type Transaction} from './firestore';
import {partyKey,partyPair,pairId,offsetEffect,type Party} from './party-offset';
import {freshBalanceContext} from './settlement-writes';
import {checkBalance,type BalanceContext} from './trade-writes';
import {today} from './ledger';
import {hasAdminPermissions,type AccountProfile} from './account-access';

function refFor(db:Firestore,p:Party){return doc(db,p.kind==='vendor'?'vendors':'retailers',p.id);}
async function activeParty(tx:Transaction,db:Firestore,p:Party){
 const row=await tx.get(refFor(db,p)),d=row.data();
 if(!d||d.deleted||d.deletedAt||d.mergedInto||(p.kind!=='vendor'&&(d.accountType??'retailer')!==p.kind))throw Error('This account has changed or was archived. Reopen the account.');
 return d;
}
export async function linkParties(db:Firestore,profile:AccountProfile,a:Party,b:Party){
 if(!hasAdminPermissions(profile.role))throw Error('Manager access required.');
 const [first,second]=partyPair(a,b),ref=doc(db,'partyLinks',pairId(a,b));
 await runTransaction(db,async tx=>{
  await Promise.all([activeParty(tx,db,first),activeParty(tx,db,second)]);
  if((await tx.get(ref)).exists())return;
  tx.set(ref,{first:first.id,second:second.id,firstKind:first.kind,secondKind:second.kind,keys:[partyKey(first),partyKey(second)],createdBy:profile.uid,createdAt:serverTimestamp()});
 });
}
export async function linkedKeys(db:Firestore,p:Party){
 const rows=await getDocsFromServer(query(collection(db,'partyLinks'),where('keys','array-contains',partyKey(p))));
 return rows.docs.flatMap(row=>(row.data().keys as string[]).filter(k=>k!==partyKey(p)));
}
type Position={net:number;ledger?:BalanceContext;version?:number};
async function position(db:Firestore,p:Party):Promise<Position>{
 if(p.kind==='vendor'){const row=await getDocFromServer(refFor(db,p));if(!row.exists()||row.data().deleted)throw Error('Vendor is unavailable.');return {net:-row.data().balancePaisa,version:row.data().version};}
 const ledger=await freshBalanceContext(db,{retailerId:p.id});
 if(ledger.checks[0].id!==p.id)throw Error('This account was merged. Open its current ledger.');
 return {net:ledger.before,ledger};
}
export async function previewOffset(db:Firestore,a:Party,b:Party){
 const [first,second]=partyPair(a,b),[one,two]=await Promise.all([position(db,first),position(db,second)]);
 return {first,second,one,two,date:today(),id:Date.now()+'-'+doc(collection(db,'partyOffsets')).id};
}
export async function postOffset(db:Firestore,profile:AccountProfile,preview:Awaited<ReturnType<typeof previewOffset>>,amount:number){
 const {first,second,one,two,id,date}=preview, linkId=pairId(first,second);
 const {delta,firstAfter,secondAfter}=offsetEffect(one.net,two.net,amount);
 if(!hasAdminPermissions(profile.role))throw Error('Manager access required.');
 await runTransaction(db,async tx=>{
  const journal=doc(db,'partyOffsets',id),posted=await tx.get(journal);
  if(posted.exists()){const d=posted.data();if(d.linkId===linkId&&d.delta===delta&&d.createdBy===profile.uid)return;throw Error('Offset reference already used.');}
  if(date!==today())throw Error('The business date changed. Reopen the preview.');
  const [link,,peer]=await Promise.all([tx.get(doc(db,'partyLinks',linkId)),activeParty(tx,db,first),activeParty(tx,db,second)]);
  if(!link.exists())throw Error('Link these accounts first.');
  for(const p of [one,two])if(p.ledger)await checkBalance(tx,db,p.ledger);
  if(second.kind==='vendor'&&(peer.version!==two.version||peer.balancePaisa!==-two.net))throw Error('Vendor balance changed. Reopen the preview.');
  const stamp=serverTimestamp(),createdAt=new Date().toISOString();
  const entry=(p:Party,signed:number,before:number,after:number,entryId:string)=>{
   tx.set(doc(db,'entries',entryId),{offsetId:id,retailerId:p.id,type:'adjustment',amount:signed,balanceBefore:before,balanceAfter:after,note:'Linked account offset',date,dueDate:'',createdAt,createdBy:profile.uid,createdRole:profile.role,createdName:profile.name,status:'approved'});
   tx.update(refFor(db,p),{ledgerUpdatedAt:stamp});
  };
  entry(first,delta,one.net,firstAfter,id);
  if(second.kind==='vendor'){
   tx.set(doc(db,'vendorEntries',id),{offsetId:id,vendorId:second.id,kind:'offset',date,amount:delta,balanceAfter:-secondAfter,note:'Linked account offset',createdBy:profile.uid,createdAt:stamp});
   tx.update(refFor(db,second),{balancePaisa:-secondAfter,lastEntryId:id,version:peer.version+1,updatedBy:profile.uid,updatedAt:stamp});
  }else entry(second,-delta,two.net,secondAfter,id+'-peer');
  tx.set(journal,{linkId,first:first.id,second:second.id,secondKind:second.kind,firstBefore:one.net,secondBefore:two.net,delta,date,createdBy:profile.uid,createdAt:stamp});
 });
}
