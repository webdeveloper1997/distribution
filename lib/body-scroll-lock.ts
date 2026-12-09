type SavedStyle={property:string;value:string;priority:string};
type LockState={owners:Set<symbol>;saved:SavedStyle[]};
const locks=new WeakMap<HTMLElement,LockState>();
// Dialogs can close in any order (including parent/child unmounts). Only the
// final owner restores the page's original overflow declarations.
export function lockBodyScroll(body:HTMLElement=document.body):()=>void{
 let state=locks.get(body);
 if(!state){state={owners:new Set(),saved:['overflow','overflow-x','overflow-y'].map(property=>({property,value:body.style.getPropertyValue(property),priority:body.style.getPropertyPriority(property)}))};locks.set(body,state);body.style.setProperty('overflow','hidden');}
 const owner=Symbol('dialog');state.owners.add(owner);
 return()=>{
  if(!state!.owners.delete(owner)||state!.owners.size)return;
  locks.delete(body);
  for(const {property} of state!.saved)body.style.removeProperty(property);
  for(const {property,value,priority} of state!.saved)if(value)body.style.setProperty(property,value,priority);
 };
}
