import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BackupJournalPaths,trackBackupWrites} from '../lib/backup-journal';

test('one journal record describes the final state of each changed path',()=>{
 const paths=new BackupJournalPaths();
 paths.add('entries/sale');
 paths.add('retailers/shop');
 paths.add('entries/sale');
 paths.add('testWorkspaces/admin/runs/test/entries/sale');
 const timestamp={type:'server timestamp'};
 assert.equal(paths.size,3);
 assert.deepEqual(paths.record(timestamp),{version:1,committedAt:timestamp,paths:['entries/sale','retailers/shop','testWorkspaces/admin/runs/test/entries/sale']});
});

test('invalid document paths and journal recursion fail closed',()=>{
 const paths=new BackupJournalPaths();
 for(const invalid of ['', 'entries', '/entries/id', 'entries//id', 'backupJournal/id'])assert.throws(()=>paths.add(invalid));
 assert.throws(()=>paths.record(null),/empty/);
});

test('tracking preserves writer chaining, arguments and reads',()=>{
 const calls:string[]=[];
 const writer={
  value:7,
  set(ref:{path:string},_data:unknown){assert.equal(this.value,7);calls.push('set:'+ref.path);return this;},
  update(ref:{path:string},_data:unknown){calls.push('update:'+ref.path);return this;},
  delete(ref:{path:string}){calls.push('delete:'+ref.path);return this;},
  get(){return this.value;}
 };
 const paths=new BackupJournalPaths(),tracked=trackBackupWrites(writer,paths);
 assert.equal(tracked.set({path:'entries/a'},{}),tracked);
 assert.equal(tracked.update({path:'entries/a'},{}),tracked);
 assert.equal(tracked.delete({path:'entries/b'}),tracked);
 assert.equal(tracked.get(),7);
 assert.deepEqual(paths.record('stamp').paths,['entries/a','entries/b']);
 assert.deepEqual(calls,['set:entries/a','update:entries/a','delete:entries/b']);
});
