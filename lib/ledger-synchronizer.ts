import type {Entry,Retailer} from './ledger';
import type {CachedAccount} from './ledger-cache';
import {upsertEntry} from './ledger-sync';

type Dependencies={
 readEntries:(retailerId?:string)=>Promise<Entry[]>;
 save:(records:CachedAccount[],bootstrap:boolean)=>Promise<void>;
 changed:(entries:Entry[])=>void;
 stateChanged:()=>void;
 failed:(error:unknown)=>void;
 online:()=>boolean;
 pending:()=>boolean;
};
export class LedgerSynchronizer{
 readonly accounts=new Map<string,CachedAccount>();
 readonly versions=new Map<string,string>();
 readonly optimistic=new Map<string,Entry>();
 retailers:Retailer[]=[];
 private requested=false;
 complete=false;busy=false;failed=false;active=true;serverSeen=false;
 constructor(private deps:Dependencies){}
 restore(records:CachedAccount[]){for(const record of records)this.accounts.set(record.id,record);this.complete=true;this.publish();}
 publish(){if(!this.active)return;let entries=[...this.accounts.values()].flatMap(a=>a.entries);for(const entry of this.optimistic.values())entries=upsertEntry(entries,entry);this.deps.changed(entries);this.deps.stateChanged();}
 async sync(){
  if(!this.active||!this.serverSeen||!this.deps.online())return;
  if(this.busy){this.requested=true;return;}
  this.requested=false;
  this.busy=true;this.failed=false;this.deps.stateChanged();
  try{
   if(!this.complete){
    // A write during bootstrap advances its account signal. Saving the old
    // version forces a follow-up account read, including inserts behind a cursor.
    const initialVersions=new Map(this.versions);
    const entries=await this.deps.readEntries();if(!this.active)return;
    const grouped=new Map<string,Entry[]>();for(const entry of entries){const rows=grouped.get(entry.retailerId)||[];rows.push(entry);grouped.set(entry.retailerId,rows);}
    for(const retailer of this.retailers)this.accounts.set(retailer.id,{id:retailer.id,version:initialVersions.get(retailer.id)??'legacy',entries:grouped.get(retailer.id)||[]});
    for(const [id,rows] of grouped)if(!this.accounts.has(id))this.accounts.set(id,{id,version:'legacy',entries:rows});
    await this.deps.save([...this.accounts.values()],true);if(!this.active)return;this.complete=true;this.publish();
   }
   while(this.active){
    const retailer=this.retailers.find(r=>this.versions.has(r.id)&&this.accounts.get(r.id)?.version!==this.versions.get(r.id));if(!retailer)break;
    const version=this.versions.get(retailer.id)!;
    const entries=await this.deps.readEntries(retailer.id);if(!this.active)return;
    const record={id:retailer.id,version,entries};
    await this.deps.save([record],false);if(!this.active)return;this.accounts.set(retailer.id,record);
    if(!this.deps.pending()&&version===this.versions.get(retailer.id))for(const entry of entries)this.optimistic.delete(entry.id);
    this.publish();
   }
  }catch(error){this.failed=true;if(this.active)this.deps.failed(error);}
  finally{this.busy=false;if(this.active){this.deps.stateChanged();if(this.requested)void this.sync();}}
 }
 dispose(){this.active=false;}
}
