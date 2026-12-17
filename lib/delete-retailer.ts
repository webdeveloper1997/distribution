import {deleteField,doc,runTransaction,serverTimestamp,type Firestore} from './firestore';
import {checkBalance,type BalanceContext} from './trade-writes';
import {today,type Retailer} from './ledger';
export async function setRetailerDeleted(database:Firestore,uid:string,retailer:Retailer,deleted:boolean,choice?:{loss:true;context:BalanceContext}|{loss:false;context?:BalanceContext}){
 await runTransaction(database,async transaction=>{
  const ref=doc(database,'retailers',retailer.id);
  const [profile,snapshot]=await Promise.all([transaction.get(doc(database,'users',uid)),transaction.get(ref)]);
  if(profile.data()?.active!==true||profile.data()?.role!=='admin')throw Error('Only an active admin can delete or restore retailers.');
  if(!snapshot.exists())throw Error('This retailer no longer exists.');
  const current=snapshot.data();
  if(current.mergedInto)throw Error('Open the current merged retailer instead of deleting an original source account.');
  if(!!current.deletedAt===deleted)throw Error(deleted?'This retailer was already deleted.':'This retailer was already restored.');
  if(current.name!==retailer.name)throw Error('The retailer name changed. Reopen its account and try again.');
  if(deleted&&!choice)throw Error('Choose whether to record the balance as a loss.');
  if(deleted&&choice){
   const {loss,context}=choice;
   if(context&&!context.checks.some(c=>c.id===retailer.id)||loss&&context.before<=0)throw Error('Check the confirmed receivable before recording a loss.');
   if(context)await checkBalance(transaction,database,context);
   const plan=doc(database,'analyticsPlans','op-writeoff-'+retailer.id);
   const old=await transaction.get(plan);
   if(loss||old.exists()){
    const body=JSON.stringify({type:'writeoff',retailer:retailer.id,amount:loss?context.before:0,date:today()});
    transaction.set(plan,{by:uid,body,version:(old.data()?.version??0)+1,at:serverTimestamp()});
   }
  }
  transaction.update(ref,deleted?{deletedAt:serverTimestamp(),deletedBy:uid}:{deletedAt:deleteField(),deletedBy:deleteField()});
 });
}
