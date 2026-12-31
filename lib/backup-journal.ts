/** Collect document paths for a single atomic business operation.
 *
 * The capture adapter writes these paths atomically with business mutations;
 * deployment rules enforce capture for client writes. Privileged maintenance
 * must use the matching journaled-commit helper.
 */
export type BackupJournalRecord<T>={version:1;paths:string[];committedAt:T};

export class BackupJournalPaths{
 private readonly paths=new Set<string>();
 private nonDelete=false;

 add(path:string,operation:'set'|'update'|'delete'='set'){
  const parts=path.split('/');
  if(!path||parts.length%2!==0||parts.some(part=>!part)||['backupJournal','backupDirty','backupActive'].includes(parts[0])){
   throw Error('Invalid backup journal document path.');
  }
  this.paths.add(path);
  if(operation!=='delete')this.nonDelete=true;
 }

 get size(){return this.paths.size;}
 get hasNonDeleteWrites(){return this.nonDelete;}

 record<T>(committedAt:T):BackupJournalRecord<T>{
  if(!this.paths.size)throw Error('An empty operation cannot be journaled.');
  return {version:1,paths:[...this.paths].sort(),committedAt};
 }
}

/** Track an SDK transaction or batch without changing its return values.
 * The caller must write the resulting record in the same atomic operation.
 * The deployment gate and privileged maintenance protocol enforce completeness.
 */
export function trackBackupWrites<T extends object>(writer:T,paths:BackupJournalPaths):T{
 return new Proxy(writer,{
  get(target,key,receiver){
   const value=Reflect.get(target,key,target);
   if(typeof value!=='function')return value;
   if(key!=='set'&&key!=='update'&&key!=='delete')return value.bind(target);
   return (...args:unknown[])=>{
    const ref=args[0] as {path?:unknown}|undefined;
    if(typeof ref?.path!=='string')throw Error('Cannot journal a write without a document path.');
    paths.add(ref.path,key as 'set'|'update'|'delete');
    const result=Reflect.apply(value,target,args);
    return result===target?receiver:result;
   };
  }
 });
}
