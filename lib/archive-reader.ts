import {where} from './firestore';
import {readAllPages} from './firestore-pages';

export async function readAccountArchives(ids:string[],isActive=()=>true){
 const unique=[...new Set(ids)];const chunks:string[][]=[];
 for(let i=0;i<unique.length;i+=30)chunks.push(unique.slice(i,i+30));
 const pages=await Promise.all(chunks.map(chunk=>readAllPages('ledgerArchives',[where('retailerIds','array-contains-any',chunk)],isActive)));
 // One source ledger can be linked to multiple original account IDs. It must
 // appear only once even when it matches separate 30-ID query chunks.
 return [...new Map(pages.flat().map(document=>[document.id,document])).values()];
}
