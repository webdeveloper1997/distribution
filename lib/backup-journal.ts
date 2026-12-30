/** Collect document paths for a single atomic business operation.
 *
 * This is a pure building block. It is not connected to production writes.
 * Enforcement, security rules, old-client handling and privileged writers must
 * be addressed before its output can be relied on as a complete journal.
 */
export type BackupJournalRecord<T>={version:1;paths:string[];committedAt:T};

export class BackupJournalPaths{
 private readonly paths=new Set<string>();

 add(path:string){
  const parts=path.split('/');
  if(!path||parts.length%2!==0||parts.some(part=>!part)||parts[0]==='backupJournal'){
   throw Error('Invalid backup journal document path.');
  }
  this.paths.add(path);
 }

 get size(){return this.paths.size;}

 record<T>(committedAt:T):BackupJournalRecord<T>{
  if(!this.paths.size)throw Error('An empty operation cannot be journaled.');
  return {version:1,paths:[...this.paths].sort(),committedAt};
 }
}

/** Prototype for tracking an SDK transaction or batch without changing it.
 * The caller must write the resulting record in the same atomic operation.
 * Do not use as a guarantee of complete capture until rules and every writer,
 * including old clients and privileged maintenance, have been audited.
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
    paths.add(ref.path);
    const result=Reflect.apply(value,target,args);
    return result===target?receiver:result;
   };
  }
 });
}
