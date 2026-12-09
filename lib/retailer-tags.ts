export type RetailerTag={id:string;name:string;createdBy?:string;createdAt?:unknown;updatedBy?:string;updatedAt?:unknown};
export const MAX_RETAILER_TAGS=20;
export function tagName(value:string,existing:RetailerTag[],id?:string){
 const name=value.trim().replace(/\s+/g,' ');
 if(!name||name.length>60)throw Error('Enter a tag name with 1–60 characters.');
 if(existing.some(tag=>tag.id!==id&&tag.name.toLowerCase()===name.toLowerCase()))throw Error('A tag with this name already exists.');
 return name;
}
export function tagIds(values:string[]){
 const unique=[...new Set(values)];
 if(unique.length>MAX_RETAILER_TAGS)throw Error(`A retailer can have up to ${MAX_RETAILER_TAGS} tags. Remove some tags before continuing.`);
 if(unique.some(id=>typeof id!=='string'||!id||id.length>128||id.includes('/')))throw Error('Invalid retailer tag.');
 return unique;
}
export function visibleTags(retailer:{tagIds?:string[]},catalog:RetailerTag[]){return catalog.filter(tag=>retailer.tagIds?.includes(tag.id));}
export function matchesCustomTags(retailer:{tagIds?:string[]},selected:string[]){return selected.every(id=>retailer.tagIds?.includes(id));}
