import {doc,runTransaction,serverTimestamp,type Firestore} from './firestore';
import {recordDirectCash} from './cash-account-writes';
import {cashAccountId,type CashAccountId} from './cash-accounts';
import {today} from './ledger';

export type Asset={id:string;name:string;worthPaisa:number;version?:number;sale?:{
 amount:number;previous:number;account:CashAccountId|'';date:string
}};
export type AssetChange={kind:'edit';name:string;worthPaisa:number}|{kind:'sell';amount:number;account:CashAccountId|''};

export async function changeAsset(db:Firestore,uid:string,asset:Asset,change:AssetChange){
 const ref=doc(db,'assets',asset.id),date=today();
 await runTransaction(db,async tx=>{
  const current=(await tx.get(ref)).data();
  if(!current||current.sale||current.version!==asset.version||current.name!==asset.name||current.worthPaisa!==asset.worthPaisa)
   throw Error('This asset has changed. Close this form and review the latest details.');
  const audit={updatedBy:uid,updatedAt:serverTimestamp(),version:(current.version??0)+1};
  if(change.kind==='edit'){
   const name=change.name.trim();
   if(!name||name.length>200)throw Error('Enter the asset name.');
   tx.update(ref,{...audit,name,worthPaisa:change.worthPaisa});
   return;
  }
  const {account,amount}=change;
  if(account!==''){
   if(!cashAccountId(account))throw Error('Choose a valid account.');
   await recordDirectCash(db,uid,{id:'asset-'+asset.id,kind:'deposit',account,amount,date,note:'Asset sale'},tx);
  }
  tx.update(ref,{...audit,worthPaisa:0,sale:{amount,account,previous:current.worthPaisa,date}});
 });
}
