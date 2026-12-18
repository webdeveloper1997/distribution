import {z} from 'zod';
import {doc,runTransaction,serverTimestamp,type Firestore} from './firestore';
import {contactFields,retailerContacts} from './retailer-contacts';
import {hasRetailerCoordinates} from './retailer-filters';
import type {Retailer} from './ledger';
import {defaultRouteCatalog,selectableAreas,type RouteCatalog} from './route-management';
import type {Vendor} from './vendor-writes';

export type ContactReview={uid:string;author:string;time:unknown;kind:'new'|'edit';body:string};
type Party=Retailer|Vendor;
const details=z.object({phone:z.string().max(40).optional(),name:z.string().trim().min(1).max(200),contacts:z.array(z.object({name:z.string().max(100),phone:z.string().max(40)})).max(10)});
const changes=z.union([details.strict(),details.extend({location:z.string().max(1000),area:z.string().trim().max(200).optional()}).strict(),z.object({notes:z.string().max(20000)}).strict(),z.object({location:z.string().trim().max(100).refine(hasRetailerCoordinates)}).strict()]);
function normalized(p:Party,input:unknown){
 const data=changes.parse(input);
 if(('balancePaisa' in p||p.accountType==='customer')&&('notes' in data||'location' in data))throw Error('Only contact details can change.');
 return 'contacts' in data?{...data,...contactFields(data.contacts)}:data;
}
function base(p:Party,patch:object){
 if('notes' in patch)return JSON.stringify(['notes' in p?p.notes:null]);
 if('location' in patch&&!('contacts' in patch))return JSON.stringify(['location' in p?p.location:null]);
 return JSON.stringify([p.name,p.phone,retailerContacts(p).map(c=>[c.name,c.phone]),...('location' in patch&&'location' in p?[p.location]:[]),...('area' in patch&&'area' in p?[p.area]:[])]);
}
export function contactRequest(actor:{uid:string;name:string},p?:Party,input?:unknown):ContactReview{
 const patch=p?normalized(p,input):null;
 return {uid:actor.uid,author:actor.name,time:serverTimestamp(),kind:p?'edit':'new',body:p&&patch?JSON.stringify({base:base(p,patch),patch}):''};
}
export function pendingPatch(p:Party){
 if(p.contactReview?.kind!=='edit')return {};
 const {base:previous,patch}=JSON.parse(p.contactReview.body);
 const result=normalized(p,patch);
 if(previous!==base(p,result))throw Error('Details changed since submission.');
 return result;
}
export function pendingCoordinates(p:Retailer){
 const review=p.contactReview;
 if(!review||p.deletedAt||p.mergedInto)return null;
 try{
  const patch=pendingPatch(p);
  return 'location' in patch&&typeof patch.location==='string'&&patch.location!==p.location&&hasRetailerCoordinates(patch.location)?review:null;
 }catch{return null;}
}
export function displayContact<T extends Party>(p:T):T{
 try{return p.contactReview?{...p,...pendingPatch(p)}:p;}catch{return p;}
}
export function contactColor(p:Party){return p.contactReview?'contact-waiting':'contact-verified';}
export async function decideContact(db:Firestore,uid:string,p:Party,approve:boolean){
 const vendor='balancePaisa' in p;
 await runTransaction(db,async tx=>{
  const ref=doc(db,vendor?'vendors':'retailers',p.id);
  const current=(await tx.get(ref)).data() as Party|undefined;
  const review=current?.contactReview;
  if(!current||!review||review.uid!==p.contactReview?.uid||review.body!==p.contactReview.body||review.kind!==p.contactReview.kind||JSON.stringify(review.time)!==JSON.stringify(p.contactReview.time))throw Error('Request changed. Refresh and retry.');
  if(approve&&('balancePaisa' in current?current.deleted:current.deletedAt||current.mergedInto))throw Error('Account is no longer active.');
  const patch=approve?pendingPatch(current):{};
  if('area' in patch&&patch.area){
   const settings=await tx.get(doc(db,'settings','routeManagement'));
   const catalog=settings.exists()?settings.data().catalog as RouteCatalog:defaultRouteCatalog();
   if(!selectableAreas(catalog).some(area=>area.name===patch.area))throw Error('This area is no longer available. Dismiss the request and select an existing area.');
  }
  tx.update(ref,{...patch,contactReview:null,...(vendor?{version:(current as Vendor).version+1,updatedBy:uid,updatedAt:serverTimestamp()}:{})});
 });
}
