// Deployment-only alpha renaming. No predicates, fields, paths or strings change.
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
export function compactRules(source){
 const tokens=identifiers(source),occupied=new Set(tokens.map(t=>t.name)),names=[];
 for(let i=1;i<tokens.length;i++)if(tokens[i-1].name==='function'&&!names.includes(tokens[i].name))names.push(tokens[i].name);
 const mapping=new Map();let sequence=0;
 for(const name of names){let alias;do{alias='r'+(sequence++).toString(36);}while(occupied.has(alias));mapping.set(name,alias);}
 const compact=rename(source,mapping),inverse=new Map([...mapping].map(([name,alias])=>[alias,name]));
 if(rename(compact,inverse)!==source)throw Error('Rule compaction failed exact round-trip verification.');
 return {source:compact,functions:mapping.size};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const source=await readFile(new URL('../firestore.rules',import.meta.url),'utf8'),result=compactRules(source);
 await writeFile(new URL('../firestore.deploy.rules',import.meta.url),result.source);
 console.log(`Prepared deployment rules: ${result.functions} function aliases; exact round-trip verified.`);
}
