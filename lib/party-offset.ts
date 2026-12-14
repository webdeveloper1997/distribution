export type PartyKind='customer'|'retailer'|'vendor';
export type Party={kind:PartyKind;id:string;name:string;phone?:string;area?:string;contacts?:{phone:string}[]};
export const partyKey=(p:Pick<Party,'kind'|'id'>)=>p.kind+':'+p.id;
export function partyPair(a:Party,b:Party){
 if(a.kind===b.kind||(![a.kind,b.kind].includes('vendor')&&a.id===b.id))throw Error('Choose two different account types.');
 return a.kind<b.kind?[a,b] as const:[b,a] as const;
}
export function pairId(a:Party,b:Party){return partyPair(a,b).map(p=>encodeURIComponent(partyKey(p)).replace(/~/g,'%7E')).join('~');}
export function nameKey(name:string){return name.toLowerCase().replace(/\((?:customers?|retailers?|vendors?)\)/g,' ').replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/\b(trader|lubricant|customer|auto)s\b/g,'$1');}
const phoneKey=(s:string)=>s.replace(/\D/g,'').replace(/^(?:0092|92|0)(?=\d{10}$)/,'');
function phones(p:Party){return [p.phone??'',...(p.contacts??[]).map(c=>c.phone)].map(phoneKey).filter(s=>s.length>=7);}
function similarWord(a:string,b:string){
 if(a===b)return true;
 if(Math.min(a.length,b.length)<4||Math.abs(a.length-b.length)>1)return false;
 let i=0,j=0,changes=0;
 while(i<a.length&&j<b.length){
  if(a[i]===b[j]){i++;j++;continue;}
  if(++changes>1)return false;
  if(a.length>=b.length)i++;
  if(b.length>=a.length)j++;
 }
 return changes+(a.length-i)+(b.length-j)<=1;
}
export function matchReason(a:Party,b:Party){
 if(phones(a).some(v=>phones(b).includes(v)))return 'Same phone';
 const left=nameKey(a.name),right=nameKey(b.name);
 if(left&&left===right)return 'Same name';
 const tokens=left.split(' ').filter(s=>s.length>=3&&!['auto','trader','oil','lubricant','customer','motor','store','shop'].includes(s));
 return tokens.some(t=>right.split(' ').some(word=>similarWord(t,word)))?'Similar name':'';
}
export function partySearch(p:Party,s:string){return nameKey(p.name+' '+(p.area??'')).includes(nameKey(s))||phones(p).some(t=>phoneKey(s).length>=3&&t.includes(phoneKey(s)));}
export function offsetLimit(first:number,second:number){return first&&second&&Math.sign(first)!==Math.sign(second)?Math.min(Math.abs(first),Math.abs(second),10000000000):0;}
// Positive means the business will receive money, negative means it owes money.
export function offsetEffect(first:number,second:number,amount:number){
 if(![first,second,amount].every(Number.isSafeInteger)||amount<=0||amount>offsetLimit(first,second))throw Error('Enter an amount within both confirmed balances.');
 const delta=-Math.sign(first)*amount;
 return {delta,firstAfter:first+delta,secondAfter:second-delta};
}
