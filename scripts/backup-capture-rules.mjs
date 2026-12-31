// Add atomic capture enforcement without changing existing business authorization.
function mask(source){
 return source.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,part=>part.replace(/[^\n]/g,' '));
}
function guardWrites(source){
 source=source.replace('allow list, delete: if false;', 'allow list: if false; allow delete: if false;');
 const layout=mask(source),changes=[];
 for(const match of layout.matchAll(/\ballow\s+([a-z, ]+)\s*:\s*if\s+/g)){
  const verbs=match[1].split(',').map(x=>x.trim());
  if(!verbs.some(v=>['write','create','update','delete'].includes(v)))continue;
  if(verbs.some(v=>['get','list','read'].includes(v)))throw Error('Mixed read/write allow requires explicit review.');
  const prefix=source.slice(match.index).match(/^allow\s+([a-z, ]+)\s*:\s*if\s+/);
  if(!prefix)throw Error('Invalid allow prefix');
  const start=match.index+prefix[0].length,end=layout.indexOf(';',start);
  if(end<0)throw Error('Unterminated allow expression');
  changes.push([start,end,match.index]);
 }
 const scopeStart=source.indexOf('// BEGIN GENERATED TEST WORKSPACE RULES');
 for(const [start,end,allowStart] of changes.reverse()){
  let expression=source.slice(start,end),gate='backupCaptured()';
  // Scope authorization is enforced once at the successful write boundary.
  // Keep the original read predicates and fixture/old-generation exceptions.
  if(scopeStart>=0&&start>scopeStart&&source.lastIndexOf('match /runs/{run}',start)>scopeStart){
   const checked=expression.trim().match(/^testChecked\(([\s\S]*)\)$/);
   if(checked)expression=checked[1];
   const scoped=/test(Member|Administrator|AccountOwner)\(\)/.test(expression)||Boolean(checked);
   expression=expression.replaceAll('testMember()','member(false)').replaceAll('testAdministrator()','administrator()').replaceAll('testAccountOwner()','accountActivityOwner()');
   if(scoped)gate='backupCapturedForRun(owner,run)';
  }
  let declaration='';
  if(expression.includes('financialEntryCreate(')){
   const name='backupEntryAuthorization'+allowStart;
   if(/\bcaptureData\b/.test(mask(expression)))throw Error('Capture authorizer parameter collision.');
   const positions=[...mask(expression).matchAll(/\brequest\.resource\.data\b/g)].map(m=>m.index);
   for(const offset of positions.reverse())expression=expression.slice(0,offset)+'captureData'+expression.slice(offset+'request.resource.data'.length);
   declaration='function '+name+'(captureData) { return '+expression+'; }\n   ';
   expression=name+'(request.resource.data)';
  }
  source=source.slice(0,allowStart)+declaration+source.slice(allowStart,start)+'('+expression+') && '+gate+source.slice(end);
 }
 return source;
}
export function combineCaptureWrites(source){
 const layout=mask(source),groups=new Map(),stack=[];
 let cursor=0;
 for(const match of layout.matchAll(/\ballow\s+([a-z, ]+)\s*:\s*if\s+/g)){
  while(cursor<match.index){if(layout[cursor]==='{')stack.push(cursor);if(layout[cursor]==='}')stack.pop();cursor++;}
  const verbs=match[1].split(',').map(x=>x.trim());
  if(verbs.some(v=>!['write','create','update','delete'].includes(v)))continue;
  const prefix=source.slice(match.index).match(/^allow\s+([a-z, ]+)\s*:\s*if\s+/);
  const start=match.index+prefix[0].length,end=layout.indexOf(';',start);
  const expression=source.slice(start,end).trim();
  const guarded=expression.match(/^\(([\s\S]*)\) && (backupCaptured\(\)|backupCapturedForRun\(owner,run\))$/);
  if(!guarded)continue; // Metadata authorization has its own atomic checks.
  const key=stack.at(-1)+':'+guarded[2],group=groups.get(key)||[];
  group.push({start:match.index,end:end+1,verbs,predicate:guarded[1],gate:guarded[2]});groups.set(key,group);
 }
 const edits=[];
 for(const group of groups.values()){
  if(group.length<2)continue;
  const methods=['create','update','delete'].filter(method=>group.some(row=>row.verbs.includes(method)||row.verbs.includes('write')));
  const predicates=methods.map(method=>group.filter(row=>row.verbs.includes(method)||row.verbs.includes('write')).map(row=>'('+row.predicate+')').join(' || '));
  let predicate=predicates.at(-1);
  for(let i=methods.length-2;i>=0;i--)predicate="request.method == '"+methods[i]+"' ? ("+predicates[i]+") : ("+predicate+")";
  const first=group[0];
  edits.push([first.start,first.end,'allow '+methods.join(',')+': if ('+predicate+') && '+first.gate+';']);
  for(const row of group.slice(1))edits.push([row.start,row.end,'']);
 }
 for(const [start,end,text] of edits.sort((a,b)=>b[0]-a[0]))source=source.slice(0,start)+text+source.slice(end);
 return source;
}
export function captureRules(source){
 source=guardWrites(source);
 const runCheck="return testOwner(owner) && get(/databases/$(database)/documents/testWorkspaces/$(owner)).data.run == run;";
 if(source.includes('BEGIN GENERATED TEST WORKSPACE RULES')&&!source.includes(runCheck))throw Error('Expected generated test run guard');
 source=source.replace(runCheck,"return request.method in ['get','list'] ? (testOwner(owner) && get(/databases/$(database)/documents/testWorkspaces/$(owner)).data.run == run) : (testCaptureRun(owner,run) ? true : (testOwner(owner) && get(/databases/$(database)/documents/testWorkspaces/$(owner)).data.run == run));");
 const original='function currentProfile() { return get(/databases/$(database)/documents/users/$(request.auth.uid)).data; }';
 if(!source.includes(original))throw Error('Unexpected profile helper; capture gate not applied.');
 source=source.replaceAll("return request.auth != null && currentProfile().active == true\n    && currentProfile().role == 'admin';", "let profile=currentProfile();\n   return request.auth != null && profile.active == true && profile.role == 'admin';");
 const captured=source.replace(original,()=>original+`
  function backupCapturedForRun(owner,run) {
   let path=/databases/$(database)/documents/backupActive/$(request.auth.uid);
   let active=getAfter(path).data;
   return (run == '' || (request.auth.uid == owner && (active.get('testRun','') == run || (request.method == 'delete' && testOwner(owner) && get(/databases/$(database)/documents/testWorkspaces/$(owner)).data.run == run))))
    && active.paths.hasAny([request.path])
    && (exists(path) ? get(path).data.nonce != active.nonce : true);
  }
  function backupCaptured() { return backupCapturedForRun('',''); }
  function testCaptureRun(owner,run) {
   return request.auth.uid == owner && getAfter(/databases/$(database)/documents/backupActive/$(request.auth.uid)).data.get('testRun','') == run;
  }
  function backupOwner(uid) {
   let p=get(/databases/$(database)/documents/users/$(request.auth.uid)).data;
   return request.auth != null && request.auth.uid == uid && p.active == true
    && p.role in ['admin','accountant','salesman','zic-salesperson'];
  }
  match /backupActive/{uid} {
   allow create,update: if backupOwner(uid)
    && request.resource.data.keys().hasOnly(['shard','nonce','marker','paths','committedAt','testRun'])
    && ('testRun' in request.resource.data ? (get(/databases/$(database)/documents/users/$(uid)).data.role == 'admin' && getAfter(/databases/$(database)/documents/testWorkspaces/$(uid)).data.run == request.resource.data.testRun) : true)
    && request.resource.data.paths is list && request.resource.data.paths.size() > 0
    && getAfter(request.resource.data.marker).data.paths.hasAll(request.resource.data.paths)
    && (exists(request.resource.data.marker) ? get(request.resource.data.marker).data.nonce != request.resource.data.nonce : true)
    && request.resource.data.marker == /databases/$(database)/documents/backupDirty/$(uid + '~' + request.resource.data.shard)
    && request.resource.data.shard.matches('^[0-9]{8}$')
    && request.resource.data.nonce.matches('^[a-zA-Z0-9]{20}$')
    && request.resource.data.committedAt == request.time
    && (resource == null ? true : resource.data.nonce != request.resource.data.nonce)
    && getAfter(/databases/$(database)/documents/backupDirty/$(uid + '~' + request.resource.data.shard)).data.nonce == request.resource.data.nonce;
  }
  match /backupDirty/{key} {
   allow create,update: if backupOwner(request.resource.data.owner)
    && key == request.auth.uid + '~' + request.resource.data.shard
    && request.resource.data.shard.matches('^[0-9]{8}$')
    && request.resource.data.keys().hasOnly(['owner','shard','paths','nonce','committedAt'])
    && request.resource.data.paths is list && request.resource.data.paths.size() > 0
    && (resource == null ? true : request.resource.data.paths.hasAll(resource.data.paths))
    && request.resource.data.committedAt == request.time
    && getAfter(/databases/$(database)/documents/backupActive/$(request.auth.uid)).data.nonce == request.resource.data.nonce
    && (!exists(/databases/$(database)/documents/backupActive/$(request.auth.uid)) || get(/databases/$(database)/documents/backupActive/$(request.auth.uid)).data.nonce != request.resource.data.nonce);
  }`);
 return combineCaptureWrites(captured);
}
