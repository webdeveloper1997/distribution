export type NumberKind='invoice'|'recovery';
export const NUMBER_BATCH_SIZE=500,NUMBER_START=1000,NUMBER_REFILL_AT=50,NUMBER_LIMIT=999999999;
export type NumberRange={id:string;kind:NumberKind;start:number;end:number;deviceId:string;ownerUid:string;ownerName:string};
export type NumberCursor=NumberRange&{next:number};
export type AssignedNumber={entryId:string;number:string;numberRangeId:string;numberSequence:number;numberDeviceId:string;createdName:string;kind:NumberKind};
export function numberKind(type:string):NumberKind{if(type==='sale'||type==='cash-sale')return 'invoice';if(type==='recovery')return 'recovery';throw Error('Only sales and recoveries receive document numbers.');}
export function shortDocumentNumber(kind:NumberKind,sequence:number){if(!Number.isSafeInteger(sequence)||sequence<NUMBER_START||sequence>NUMBER_LIMIT)throw Error('Document number is outside the supported range.');return `${kind==='invoice'?'INV':'REC'}-${String(sequence).padStart(6,'0')}`;}
export function availableNumbers(ranges:NumberCursor[]){return ranges.reduce((sum,range)=>sum+Math.max(0,range.end-range.next+1),0);}
export function recorderName(profile:{role:unknown;name:string}){const name=profile.role==='admin'?'Muhammad':profile.name.trim();if(!name||name.length>100)throw Error('Reconnect to confirm the recorder name.');return name;}
export function referenceFields(value:Partial<AssignedNumber>){const result:Record<string,string|number>={};for(const key of ['number','numberRangeId','numberSequence','numberDeviceId','createdName'] as const)if(value[key]!==undefined)result[key]=value[key]!;return result;}
export class NumberingUnavailable extends Error{constructor(){super('No reserved numbers are available on this device. Connect once to get another batch. Your entry has not been submitted.');}}
