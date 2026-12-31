// Deployment-only compaction. Preserve predicates, document paths and field names.
import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
function identifiers(source){
 const result=[];
 for(let i=0;i<source.length;){
  if(source.startsWith('//',i)){const end=source.indexOf('\n',i);i=end<0?source.length:end;continue;}
  if(source.startsWith('/*',i)){const end=source.indexOf('*/',i+2);if(end<0)throw Error('Unclosed rules comment.');i=end+2;continue;}
  if(source[i]==="'"||source[i]==='"'){const quote=source[i++];while(i<source.length){if(source[i]==='\\'){i+=2;continue;}if(source[i++]===quote)break;}continue;}
  if(/[A-Za-z_]/.test(source[i])){const start=i++;while(i<source.length&&/[A-Za-z0-9_]/.test(source[i]))i++;result.push({name:source.slice(start,i),start,end:i});continue;}
  i++;
 }
 return result;
}
function rename(source,mapping){
 const parts=[];let offset=0;
 for(const token of identifiers(source)){
  if(!mapping.has(token.name)||source.slice(0,token.start).trimEnd().endsWith('.')||!/^\s*\(/.test(source.slice(token.end)))continue;
  parts.push(source.slice(offset,token.start),mapping.get(token.name));offset=token.end;
 }
 parts.push(source.slice(offset));return parts.join('');
}
// Shorten function-local symbols while preserving the literal schema and path segments.
function compactLocals(source){
 if(!source.includes('// BEGIN GENERATED TEST WORKSPACE RULES'))return source;
 const tokens=identifiers(source),occupied=new Set(tokens.map(t=>t.name)),aliases=new Map();
 const layout=source.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,part=>' '.repeat(part.length));
 const replacements=new Map();
 let cursor=0,sequence=0;
 for(const match of layout.matchAll(/\bfunction\s+\w+\(([^)]*)\)\s*\{/g)){
  let end=match.index+match[0].length,depth=1;
  while(end<layout.length&&depth){if(layout[end]==='{')depth++;if(layout[end]==='}')depth--;end++;}
  if(depth)throw Error('Unclosed rule function while compacting locals.');
  const parameters=match[1].trim()?match[1].split(',').map(name=>name.trim()):[];
  const names=new Set([...parameters,...[...layout.slice(match.index,end).matchAll(/\blet\s+(\w+)\s*=/g)].map(m=>m[1])].filter(name=>name.length>=3));
  while(cursor<tokens.length&&tokens[cursor].start<match.index)cursor++;
  for(;cursor<tokens.length&&tokens[cursor].start<end;cursor++){
   const token=tokens[cursor];
   if(!names.has(token.name)||layout.slice(0,token.start).trimEnd().endsWith('.')||
     layout[token.start-1]==='/'||layout[token.end]==='/'||/^\s*\(/.test(layout.slice(token.end)))continue;
   if(!aliases.has(token.name)){
    let alias;
    do{const n=sequence++;alias=n<260?'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[Math.floor(n/10)]+(n%10):'V'+n.toString(36);}while(occupied.has(alias));
    aliases.set(token.name,alias);
   }
   replacements.set(token.start,aliases.get(token.name));
  }
 }
 const rewrite=(text,tokens,lookup)=>{
  const parts=[];let offset=0;
  for(const token of tokens){
   const replacement=lookup(token);
   if(!replacement)continue;
   parts.push(text.slice(offset,token.start),replacement);offset=token.end;
  }
  return parts.join('')+text.slice(offset);
 };
 const result=rewrite(source,tokens,token=>replacements.get(token.start));
 const inverse=new Map([...aliases].map(([name,alias])=>[alias,name]));
 if(rewrite(result,identifiers(result),token=>inverse.get(token.name))!==source)throw Error('Rule local compaction failed exact round-trip verification.');
 return result;
}
// Share repeated reads of the current request. Never rewrite a quoted literal,
// comment, field selector or interpolated document path. Re-expand the output
// and compare every byte before allowing the generated rules to be deployed.
function compactContext(source){
 const anchor='match /databases/{database}/documents {';
 if(!source.includes(anchor))return source;
 const pairs=[
  ['request.resource.data.createdBy == request.auth.uid','AG'],['request.resource.data.createdAt == request.time','AH'],
  ['request.resource.data.updatedBy == request.auth.uid','AI'],['request.resource.data.updatedAt == request.time','AJ'],
  ['resource.data.createdBy == request.auth.uid','AK'],["resource.data.status == 'pending'",'AL'],
  ["request.resource.data.get('handoverReserved',0)",'AM'],["resource.data.get('deletedAt',null)",'AN'],
  ["request.resource.data.get('type','')",'AO'],["resource.data.get('status','approved')",'AP'],
  ["resource.data.get('walletAmount',0)",'AQ'],["resource.data.get('walletRequestedAccount',null)",'AR'],
  ['request.resource.data.diff(resource.data).affectedKeys()','D'],
  ['request.resource.data.updatedBy','AA'],['request.resource.data.updatedAt','AB'],
  ['request.resource.data.productId','AC'],['request.resource.data.run','AD'],
  ['request.resource.data.payment','AE'],['request.resource.data.body','AF'],
  ['request.resource.data.keys()','F'],['request.resource.data.version','G'],['resource.data.version','H'],
  ['request.resource.data.account','J'],['request.resource.data.staffId','M'],['request.resource.data.lastEntryId','Q'],
  ['request.resource.data.date','W'],['request.resource.data.amount','X'],['request.resource.data.returnId','Z'],
  ['request.resource.data.operationId','I'],['request.resource.data.operationKind','K'],
  ['request.resource.data.kind','B'],['request.resource.data.status','S'],['resource.data.status','P'],
  ['request.resource.data.vendorId','V'],['request.resource.data.createdBy','C'],['request.resource.data.createdAt','E'],
  ['request.resource.data.retailerId','R'],['resource.data.retailerId','L'],['resource.data.type','Y'],
  ['request.auth != null','A'],['request.resource.data','N'],['resource.data','O'],['request.auth.uid','U'],['request.time','T']];
 const tokens=identifiers(source),names=new Set(tokens.map(t=>t.name));
 if(pairs.some(([,fn])=>names.has(fn)))throw Error('Reserved rule helper name is already used.');
 let end=0;const out=[];
 for(const token of tokens){
  if(token.start<end||!['request','resource'].includes(token.name))continue;
  if(source[token.start-1]==='.'||source.slice(token.start-2,token.start)==='$(')continue;
  const hit=pairs.find(([path])=>source.startsWith(path,token.start)&&!/[A-Za-z0-9_]/.test(source[token.start+path.length]??''));
  if(hit){out.push(source.slice(end,token.start),hit[1]+'()');end=token.start+hit[0].length;}
 }
 const body=out.join('')+source.slice(end);
 const inverse=new Map(pairs.map(([path,fn])=>[fn,path]));
 let restored='',last=0;
 for(const t of identifiers(body)){if(inverse.has(t.name)){restored+=body.slice(last,t.start)+inverse.get(t.name);last=t.end+2;}}
 if(restored+body.slice(last)!==source)throw Error('Rule context compaction failed exact round-trip verification.');
 const helpers=pairs.map(([path,fn])=>'  function '+fn+'() { return '+path+'; }').join('\n');
 return body.replace(anchor,anchor+'\n'+helpers);
}
export function compactRules(source){
 const tokens=identifiers(source),occupied=new Set(tokens.map(t=>t.name)),names=[];
 for(let i=1;i<tokens.length;i++)if(tokens[i-1].name==='function'&&!names.includes(tokens[i].name))names.push(tokens[i].name);
 const mapping=new Map();let sequence=0;
 for(const name of names){let alias;do{const n=sequence++;alias=n<260?'abcdefghijklmnopqrstuvwxyz'[Math.floor(n/10)]+(n%10):'z'+n.toString(36);}while(occupied.has(alias));mapping.set(name,alias);}
 const compact=rename(source,mapping),inverse=new Map([...mapping].map(([name,alias])=>[alias,name]));
 if(rename(compact,inverse)!==source)throw Error('Rule compaction failed exact round-trip verification.');
 return {source:compactContext(compactLocals(compact)),functions:mapping.size};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 let source=await readFile(new URL('../firestore.rules',import.meta.url),'utf8');
 if(process.env.NEXT_PUBLIC_INCREMENTAL_CAPTURE==='true'){const {captureRules}=await import('./backup-capture-rules.mjs');source=captureRules(source);}
 const result=compactRules(source);
 await writeFile(new URL('../firestore.deploy.rules',import.meta.url),result.source);
 console.log(`Prepared deployment rules: ${result.functions} function aliases; exact round-trip verified.`);
}
