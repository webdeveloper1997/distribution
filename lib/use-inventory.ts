'use client';
import {useProvisionalStock} from './provisional-inventory';
import {useEffect,useState} from 'react';
import {inventoryForRole,ZIC_BRAND_ID} from './staff-visibility';
import {collection,onSnapshot,query,where,documentId} from './firestore';
import {db} from './firebase';
import {readArchiveCache,saveArchiveCache} from './ledger-cache';
import {inventoryView,type InventoryBrand,type InventoryCategory,type InventoryProduct,type InventoryView} from './inventory';
type InventoryData={brands:InventoryBrand[];categories:InventoryCategory[];products:(InventoryProduct|InventoryView)[]};
const empty=():InventoryData=>({brands:[],categories:[],products:[]});
// Only mounted on the inventory screen. SDK listeners charge changed docs
// after the initial load, never a scan per retailer, filter or page interaction.
export function useInventory(scope:string,manage:boolean,role:string){
 const pending=useProvisionalStock();
 const [data,setData]=useState<InventoryData>(empty),[loaded,setLoaded]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState(true),[attempt,setAttempt]=useState(0);
 useEffect(()=>{let active=true;const stops:(()=>void)[]=[];setData(empty());setLoaded(false);setError('');setSaved(true);
  const cacheKey=manage?'inventory-admin-v2':role==='zic-salesperson'?'inventory-zic-view-v2':'inventory-view-v1';
  void (async()=>{const archive=await readArchiveCache<InventoryData>(scope,cacheKey).catch(()=>undefined)??(role==='zic-salesperson'?await readArchiveCache<InventoryData>(scope,'inventory-view-v1').catch(()=>undefined):undefined);let current=inventoryForRole(archive??empty(),role);if(!manage)current={...current,products:current.products.map(inventoryView)};if(!active)return;setData(current);if(archive)setLoaded(true);const seen=new Set<string>(),cached=new Set(['brands','categories','products']);
   for(const [key,path] of [['brands','inventoryBrands'],['categories','inventoryCategories'],['products',manage?'inventoryProducts':'inventoryViews']] as const){
    stops.push(onSnapshot(role==='zic-salesperson'&&key!=='categories'?query(collection(db,path),where(key==='brands'?documentId():'brandId','==',ZIC_BRAND_ID)):collection(db,path),{includeMetadataChanges:true},snapshot=>{
     if(!active)return;
     // A partial SDK cache must not erase a previously complete local snapshot.
     if(snapshot.metadata.fromCache){cached.add(key);setSaved(true);return;}
     const incoming=snapshot.docs.map(row=>({...row.data(),id:row.id}));
     current={...current,[key]:key==='products'&&!manage?incoming.map(row=>inventoryView(row as InventoryView)):incoming};seen.add(key);cached.delete(key);current=inventoryForRole(current,role);setData(current);setLoaded(seen.size===3);setSaved(cached.size>0);setError('');
     if(seen.size===3)void saveArchiveCache(scope,cacheKey,current).catch(()=>{});
    },()=>{if(active)setError('Inventory unavailable. Reconnect and retry.');}));
   }
  })();return()=>{active=false;for(const stop of stops)stop();};
 },[scope,manage,role,attempt]);
 const proposals:InventoryView[]=[];for(const value of pending.stock.values())for(const entry of value.entries){const info=entry.returnInfo;if(info?.newProduct&&!data.products.some(p=>p.id===info.productId)&&!proposals.some(p=>p.id===info.productId))proposals.push({id:info.productId,name:info.productName,brandId:info.brandId,...info.newProduct,quantityPieces:0,inventoryVerified:false,version:0});}
 const display:InventoryData={...data,products:[...data.products,...proposals]},visible=inventoryForRole(display,role);return {...visible,products:manage?visible.products:visible.products.map(inventoryView),loaded,error,saved,retry:()=>setAttempt(n=>n+1)};
}
