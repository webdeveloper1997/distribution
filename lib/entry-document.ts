import {creditDueDate} from './credit-terms';
import type {Entry} from './ledger';
import {saleTotal} from './sale-discount';
import {makeTradeLine,tradeTotal} from './stock-trade';
// Pending item details are an untrusted bounded payload, not financial state.
// Decode and validate before rendering or posting; costs never enter this data.
export function decodeEntry(data:Record<string,any>,id:string):Entry{
 const entry={...data,id} as Entry;
 if(typeof data.itemsJson==='string'){
  try{if(data.itemsJson.length>30000)throw Error();const raw=JSON.parse(data.itemsJson);if(!Array.isArray(raw))throw Error();const items=raw.map(makeTradeLine);if(items.some((line,index)=>line.amount!==raw[index].amount)||saleTotal(items,entry.discountPaisa??0)!==entry.amount)throw Error();entry.items=items;}
  catch{entry.items=[];entry.itemsInvalid=true;}
 }
 return entry;
}
export function encodeEntry(entry:Entry){
 const {id:_,items,itemsInvalid:__,...data}=entry;
 if(entry.type==='sale')data.dueDate=creditDueDate(entry.date);
 if(items)data.itemsJson=JSON.stringify(items.map(makeTradeLine));
 if(entry.revisions)data.revisions=entry.revisions.map(revision=>{const {items:oldItems,...old}=revision;return {...old,...(oldItems?{itemsJson:revision.itemsJson??JSON.stringify(oldItems)}:{})};});
 return data;
}
