import {makeTradeLine,type TradeLine} from './stock-trade';
import {cashAccountId,type CashAccountId} from './cash-accounts';
import type {InventoryView} from './inventory';
export type PurchaseDraft={id:string;items:TradeLine[];payment:'cash'|'credit'|'advance';account:CashAccountId;amount:string;date:string;note:string};
export type PriceDraft={open:boolean;step:'select'|'quantity'|'price';selected:InventoryView|null;editing:number|null;cartons:string;pieces:string;price:string;basis:'piece'|'carton'|'total';location:'office'|'warehouse'};
function read(key:string){try{return typeof localStorage==='undefined'?null:JSON.parse(localStorage.getItem(key)??'null');}catch{return null;}}
export function readPurchaseDraft(key:string):PurchaseDraft|null{
 const d=read(key);try{return d&&typeof d.id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(d.id)&&Array.isArray(d.items)&&d.items.length<=8&&['cash','credit','advance'].includes(d.payment)&&cashAccountId(d.account)&&typeof d.amount==='string'&&typeof d.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d.date)&&typeof d.note==='string'?{...d,items:d.items.map(makeTradeLine)}:null;}catch{return null;}
}
export function readPriceDraft(key:string):PriceDraft|null{
 const d=read(key);return d&&typeof d.open==='boolean'&&['select','quantity','price'].includes(d.step)&&['piece','carton','total'].includes(d.basis)&&['office','warehouse'].includes(d.location)&&[d.cartons,d.pieces,d.price].every(v=>typeof v==='string'&&v.length<=100)&&(d.editing===null||Number.isInteger(d.editing)&&d.editing>=0&&d.editing<8)&&(d.selected===null||typeof d.selected?.id==='string'&&typeof d.selected.name==='string'&&typeof d.selected.brandId==='string'&&Number.isSafeInteger(d.selected.quantityPieces)&&Number.isSafeInteger(d.selected.piecesPerCarton)&&d.selected.piecesPerCarton>0)?d:null;
}
export function savePurchaseDraft(key:string,value:PurchaseDraft|PriceDraft){try{localStorage.setItem(key,JSON.stringify(value));return true;}catch{return false;}}
export function clearPurchaseDraft(key:string){try{localStorage.removeItem(key);}catch{}}
