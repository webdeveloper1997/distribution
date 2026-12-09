export type Route={id:string;name:string};
export type Area={id:string;name:string;aliases:string[];routeId:string;deleted:boolean};
export type RouteCatalog={areas:Area[];routes:Route[]};
const names='Aabpara|Adyala Road|Pwd|Ali Pur|Bahria Phase 7|Bhara Kahu|Bari Imam|Bhatta Chowk|Bewal|Burma Pull|Car Chowk|CBR Town|Chak Shahzad|Chakbeli Road|Chakri Road|Chowk Pindori|D-12|Dhok Mustakeem|E-11|F-10|F-8|F-6|Faizabad|Fire-Bridge|G-10|G-11|G-12|G-7|Ghauri Phase 5|Jinnah super|Golra Shareef|Golra Station|Highcourt Road|I-10|I-9|IJP Road|Jinnah Garden|Kahuta|Kallar Syedan|Karachi Company|Khadda Market|Khanna Road|Kuri Road|Media town|Naval Anchorage|Pakistan Town|Palace Market|Peer Wadhai|Peshawar More|Rawat|Sanam chowk|Sawan|Shah Bagh|Sihala|Sitara market|Smily Road|Tali Mori|Taramri|Terlai|Ternol|Thanda Pani|Said-Pur Village'.split('|');
const key=(name:string)=>name.trim().replace(/\s+/g,' ').toLowerCase();
export function defaultRouteCatalog():RouteCatalog{return {routes:[],areas:names.map((name,i)=>({id:'area-'+i,name,aliases:name==='Ali Pur'?['Alipur']:[],routeId:'',deleted:false}))};}
export function resolveArea(value:string,catalog:RouteCatalog){const area=catalog.areas.find(a=>[a.name,...a.aliases].some(name=>key(name)===key(value)));return area?(area.deleted?'':area.name):value.trim();}
export function selectableAreas(catalog:RouteCatalog){return catalog.areas.filter(a=>!a.deleted).sort((a,b)=>a.name.localeCompare(b.name));}
export function selectedArea(value:string,catalog:RouteCatalog){const name=resolveArea(value,catalog);return selectableAreas(catalog).some(a=>a.name===name)?name:'';}
export type CatalogChange={type:'assign-areas';routeId:string;assign:string[];unassign:string[];expected:Record<string,string>}|{type:'save-route';id:string;name:string}|{type:'delete-route';id:string}|{type:'save-area';id:string;name:string;routeId:string}|{type:'delete-area';id:string};
export function changeCatalog(catalog:RouteCatalog,change:CatalogChange):RouteCatalog{
 const next=structuredClone(catalog);
 if(change.type==='assign-areas'){
  if(!next.routes.some(r=>r.id===change.routeId))throw Error('Route no longer exists. Reopen the route.');
  const ids=[...change.assign,...change.unassign];if(ids.length>300||new Set(ids).size!==ids.length)throw Error('Check the selected areas.');
  for(const id of ids){const area=next.areas.find(a=>a.id===id&&!a.deleted);if(!area)throw Error('An area no longer exists. Reopen the route.');if(change.expected[id]!==area.routeId)throw Error('Area assignments changed on another device. Reopen the route before saving.');if(change.unassign.includes(id)&&area.routeId!==change.routeId)throw Error('This area is no longer in the route.');area.routeId=change.assign.includes(id)?change.routeId:'';}
  return next;
 }
 if(change.type==='delete-route'){if(!next.routes.some(r=>r.id===change.id))throw Error('Route no longer exists.');next.routes=next.routes.filter(r=>r.id!==change.id);next.areas=next.areas.map(a=>a.routeId===change.id?{...a,routeId:''}:a);return next;}
 if(change.type==='delete-area'){const area=next.areas.find(a=>a.id===change.id&&!a.deleted);if(!area)throw Error('Area no longer exists.');area.deleted=true;area.routeId='';return next;}
 const name=change.name.trim().replace(/\s+/g,' ');
 if(!name||name.length>100)throw Error('Enter a name with 1–100 characters.');
 if(change.type==='save-route'){
  if(next.routes.some(r=>r.id!==change.id&&key(r.name)===key(name)))throw Error('A route with this name already exists.');
  const route=next.routes.find(r=>r.id===change.id);if(route)route.name=name;else next.routes.push({id:change.id,name});
 }else{
  if(change.routeId&&!next.routes.some(r=>r.id===change.routeId))throw Error('Select an existing route.');
  if(next.areas.some(a=>a.id!==change.id&&[a.name,...a.aliases].some(alias=>key(alias)===key(name))))throw Error('This area name is already used or reserved by an earlier area.');
  const area=next.areas.find(a=>a.id===change.id);if(area){if(area.deleted)throw Error('Area was deleted.');if(area.name!==name)area.aliases=[...new Set([...area.aliases,area.name])];area.name=name;area.routeId=change.routeId;}else next.areas.push({id:change.id,name,routeId:change.routeId,aliases:[],deleted:false});
 }
 if(next.routes.length>100||next.areas.length>300||next.areas.some(a=>a.aliases.length>50))throw Error('Catalog limit reached.');
 return next;
}

export const NO_ROUTE='__no_route__',NO_AREA='__no_area__';
export function matchesRouteArea(value:string,catalog:RouteCatalog,routeId='',areaName=''){
 const name=resolveArea(value,catalog),target=areaName===NO_AREA?'':resolveArea(areaName,catalog),area=catalog.areas.find(a=>!a.deleted&&a.name===name);if(areaName&&areaName!==NO_AREA&&!target)return false;
 return (!areaName||(areaName===NO_AREA?!name:name===target))&&(!routeId||(routeId===NO_ROUTE?!area?.routeId:area?.routeId===routeId));
}
export function filterAreaNames(catalog:RouteCatalog,routeId:string,usedNames:string[]=[]){return [...new Set([...selectableAreas(catalog).map(a=>a.name),...usedNames.map(name=>resolveArea(name,catalog))].filter(name=>name&&matchesRouteArea(name,catalog,routeId)))].sort((a,b)=>a.localeCompare(b));}
