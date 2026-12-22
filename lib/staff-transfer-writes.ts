import {testHandoverRecipient} from './test-workspace-model';
import {walletDepositReference,type WalletDepositProof} from './wallet-recovery';
import {recordDirectCash} from './cash-account-writes';
import {postTransaction} from './post-transaction';
import {doc,isScopedTestDatabase,runTransaction,serverTimestamp,increment,type Firestore} from './firestore';
import {recorderName} from './document-numbers';
import type {AccountProfile} from './account-access';
import {cashTransferRecipient,validateTransferInput,transferWalletDelta,transferCashValue,transferCashLegs,type StaffTransfer,type TransferInput} from './staff-transfers';
type Action='save'|'receive'|'cancel';
export async function writeStaffTransfer(db:Firestore,profile:AccountProfile,id:string,expected:StaffTransfer|null,action:Action,input?:TransferInput,reason='',outer?:import('./firestore').Transaction){
 if(!id||id.includes('/'))throw Error('Invalid handover reference.');
 if(input)validateTransferInput(input);
 if(reason.length>1000)throw Error('Keep the correction reason within 1,000 characters.');
 return postTransaction(outer,db,async tx=>{
  const ref=doc(db,'staffCashTransfers',id),[actorSnap,snapshot]=await Promise.all([tx.get(doc(db,'users',profile.uid)),tx.get(ref)]);
  const actor=actorSnap.data();
  if(!actor?.active)throw Error('An active account is required.');
  const before=snapshot.exists()?{...snapshot.data(),id} as StaffTransfer:null;
  if((before?.version??0)!==(expected?.version??0)||!!before!==!!expected)throw Error('Cash handover changed. Close this window and reopen it.');
  const actorName=recorderName(actor as {role:string;name:string});
  const admin=actor.role==='admin',stamp=serverTimestamp(),version=(before?.version??0)+1;
  let after:StaffTransfer;
  if(!before){
   if(action!=='save'||actor.role!=='zic-salesperson'||!input)throw Error('Only Hassan can submit this cash handover.');
   after={id,...input,senderId:profile.uid,senderName:actorName,status:'pending',version,createdBy:profile.uid,createdAt:stamp,updatedBy:profile.uid,updatedAt:stamp,lastEventId:id+'-'+String(version).padStart(10,'0'),lastActorName:actorName,lastReason:''};
  }else{
   if(before.status==='cancelled')throw Error('This handover was cancelled.');
   if(action==='receive'){
    const delegated=admin&&!!outer&&before.recipientKind==='cash';
    const sampleRecipient=isScopedTestDatabase(db)&&before.recipientId===testHandoverRecipient(actor.role);
    if(before.status!=='pending'||!delegated&&!sampleRecipient&&before.recipientId!==profile.uid)throw Error('Only the selected recipient can confirm receipt.');
    const recipientName=delegated||sampleRecipient?before.recipientName:actorName;
    after={...before,recipientName,status:'received',receivedBy:before.recipientId,receivedName:recipientName,receivedAmount:before.amount,receivedAt:stamp};
   }else{
    if(!admin&&(before.senderId!==profile.uid||before.status!=='pending'))throw Error('Only admin can change a received handover.');
    if(before.status==='received'&&before.walletAmount)throw Error('Received split handovers are locked.');
    if(before.status==='received'&&(!reason.trim()||action!=='save'))throw Error('Explain the admin correction.');
    if(action==='cancel'){
     after={...before,status:'cancelled'};
    }else{
     if(!input)throw Error('Enter the handover details.');
     if(before.status==='received'&&(input.recipientId!==before.recipientId||input.recipientKind!==before.recipientKind))throw Error('The acknowledged recipient cannot be changed.');
     after={...before,...input,...(before.status==='received'?{recipientName:before.recipientName}:{})};
    }
   }
   after={...after,version,updatedBy:profile.uid,updatedAt:stamp,lastEventId:id+'-'+String(version).padStart(10,'0'),lastActorName:actorName,lastReason:reason.trim()};
  }
  validateTransferInput(after);
  const target=await tx.get(doc(db,'staffDirectory',after.recipientId)),targetData=target.data();
  if((after.status==='pending'||action==='receive'&&!admin)&&(!targetData||targetData.active===false||typeof targetData.name!=='string'||!cashTransferRecipient(targetData.role,targetData.name)||targetData.role!==(after.recipientKind==='staff'?'salesman':'accountant')))throw Error('Choose an active Tajammul or Imran account.');
  if(after.status==='pending'&&after.recipientName!==targetData?.name)throw Error('Recipient details changed. Reopen the form.');
  const ids=[...new Set([after.senderId,...(after.recipientKind==='staff'&&after.status==='received'?[after.recipientId]:[])])];
  const deltas=new Map(ids.map(uid=>[uid,transferWalletDelta(before,after,uid)]));
  // Recipients confirm from their own session. Source cash is checked by rules
  // without exposing another staff member's wallet to the receiving salesman.
  for(const uid of ids){
   const delta=deltas.get(uid)!;
   if((uid===profile.uid||admin)&&(delta.reserved>0||delta.balance<0)){
    const wallet=await tx.get(doc(db,'staffCashAccounts',uid)),w=wallet.data()??{},available=(w.balance??0)+(w.pending??0)-(w.handoverReserved??0);
    const needed=Math.max(delta.reserved,-delta.balance);
    if(needed>available+(action==='receive'?before?.amount??0:0))throw Error('Insufficient cash available for this handover.');
   }
  }
  const cashDelta=transferCashValue(after)-transferCashValue(before);
  if(cashDelta<0){const cash=await tx.get(doc(db,'cashAccounts','cash'));if((cash.data()?.balance??0)+cashDelta<0)throw Error('Cash in hand is insufficient for this correction.');}
  for(const uid of ids){
   const delta=deltas.get(uid)!;
   tx.set(doc(db,'staffCashAccounts',uid),{balance:increment(delta.balance),pending:increment(0),handoverReserved:increment(delta.reserved),operationKind:'staff-transfer',operationId:id,updatedBy:profile.uid,updatedAt:stamp},{merge:true});
  }
  if(transferCashValue(before)||transferCashValue(after)){
   tx.set(doc(db,'cashAccounts','cash'),{balance:increment(cashDelta),pending:increment(0),operationKind:'staff-transfer',operationId:id,updatedBy:profile.uid,updatedAt:stamp},{merge:true});
  }
  const {id:_,...data}=after;
  tx.set(ref,data);
  tx.set(doc(db,'staffTransferEvents',after.lastEventId),{transferId:id,version,action:!before?'submitted':action==='receive'?'received':action==='cancel'?'cancelled':before.status==='received'?'corrected':'edited',actorId:profile.uid,actorName,actorRole:actor.role,reason:reason.trim(),before:before?Object.fromEntries(Object.entries(before).filter(([k])=>k!=='id')):{},after:data,createdAt:stamp});
  for(const leg of transferCashLegs(before,after)){
   const recordId='staff-transfer-'+after.lastEventId+'-'+leg.leg,note=after.senderName+' → '+after.recipientName+(before?.status==='received'?' · Admin correction: '+reason.trim():' · Cash received');
   const common={transferId:id,eventId:after.lastEventId,leg:leg.leg,date:leg.date,createdBy:profile.uid,createdAt:stamp,note};
   tx.set(doc(db,'cashHandovers',recordId),{...common,staffId:after.senderId,staffName:after.senderName,amount:leg.amount,createdName:actorName});
   tx.set(doc(db,'cashMovements',recordId),{...common,kind:'staff-transfer',account:'cash',amount:Math.abs(leg.amount),direction:leg.amount<0?'out':'in'});
  }
  return after;
 });
}

export async function confirmWalletDeposit(db:Firestore,uid:string,expected:StaffTransfer,account:NonNullable<StaffTransfer['walletDeposit']>,proof:WalletDepositProof){
 if(!['muhammad-easypaisa','col-abdul-waheed-easypaisa','albaraka-ct','albaraka-2'].includes(account))throw Error('Choose a company account.');
 await runTransaction(db,async tx=>{
  const ref=doc(db,'staffCashTransfers',expected.id),snap=await tx.get(ref),row=snap.data() as StaffTransfer|undefined;
  if(!row||row.version!==expected.version||row.status!=='received'||!row.walletAmount||row.walletDeposit)throw Error('This wallet receipt changed or is already deposited.');
  const reference=walletDepositReference(proof,row.walletAmount);
  await recordDirectCash(db,uid,{id:'wallet-bank-'+account+'-'+reference,account,kind:'deposit',amount:row.walletAmount,date:proof.date,note:'Staff wallet deposit '+expected.id},tx);
  tx.update(ref,{walletDeposit:account,walletDepositAt:serverTimestamp(),walletBankReference:reference});
 });
}
