import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {isDeepStrictEqual} from 'node:util';

const root='https://firestore.googleapis.com/v1/projects/credit-recovery-88d3b/databases/(default)/documents';
const groups={
 'Aabpara':['Ab-Para','Ab-Para Market','Abpara'],
 'Adyala Road':[],
 'Pwd':['PWD','Ahmed Plaza, PWD'],
 'Ali Pur':['Alipur'],
 'Bahria Phase 7':['BahriaTown Phase 7'],
 'Bhara Kahu':['Bara kahu','Bara Kahu','Bara-Kaho','Bara-kahu','Bara-Kahu'],
 'Bari Imam':['Bari-Maam'],
 'Bhatta Chowk':['Bata Chowk'],
 'Bewal':['Behwal'],
 'Burma Pull':['Berma Pull'],
 'Car Chowk':[], 'CBR Town':[],
 'Chak Shahzad':['Chak-Shahzad','Chakshahzad'],
 'Chakbeli Road':['Chakbali Road'], 'Chakri Road':[],
 'Chowk Pindori':['Chok Pindori','Chok-Pindori','Chowk Pandori'],
 'D-12':[], 'Dhok Mustakeem':[],
 'E-11':['E/11'], 'F-10':[], 'F-8':['F/8'], 'F-6':['F6'],
 'Faizabad':[], 'Fire-Bridge':['Firebridge'],
 'G-10':['G/10','G-10 Markaz'], 'G-11':['G/11'], 'G-12':[], 'G-7':[],
 'Ghauri Phase 5':['Ghauri 5','Ghauri Phase-V','Ghauri V'],
 'Jinnah super':['Ginnah Super'],
 'Golra Shareef':['Golra'], 'Golra Station':[],
 'Highcourt Road':['Hicourt Road'],
 'I-10':['I-10/4'], 'I-9':['I-9 Markaz'], 'IJP Road':['I.J.P Road'],
 'Jinnah Garden':['Jinnah garden'], 'Kahuta':['kahuta','Kahota'],
 'Kallar Syedan':['Kaler','Kaler Sydan','Kaler-Sydan','Kaler-Syden Road'],
 'Karachi Company':[], 'Khadda Market':['Khada Market','Khada Mkt'],
 'Khanna Road':['Khana','Khana Rd','Khana Road','Khana Service','Khana-Pull'],
 'Kuri Road':[], 'Media town':['Media Town'], 'Naval Anchorage':['Naval'],
 'Pakistan Town':[], 'Palace Market':[],
 'Peer Wadhai':['Peer-Wadahi','Peer-Wadhai','Peer-Wahdai'],
 'Peshawar More':[], 'Rawat':[], 'Sanam chowk':['Sanam Chowk'],
 'Sawan':['Sawaan','Swaan','Swaan Camp'], 'Shah Bagh':[], 'Sihala':[],
 'Sitara market':['Sitara Market'], 'Smily Road':[], 'Tali Mori':['Tahli Mori'],
 'Taramri':['Taramri Chowk','Tramri'], 'Terlai':['(Terlai','Terlaai'],
 'Ternol':['Tarnol 26 Number','Ternol 26 No'], 'Thanda Pani':[],
 'Said-Pur Village':['Village Said-Pur'],
};
const mapping=new Map();
for(const [target,aliases] of Object.entries(groups))for(const source of [target,...aliases]){
 if(mapping.has(source))throw Error('Duplicate mapping: '+source);
 mapping.set(source,target);
}
async function api(path,body){
 const response=await fetch(root+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
 const data=await response.json();if(!response.ok)throw Error(`${response.status}: ${JSON.stringify(data)}`);return data;
}
async function list(){let docs=[],page='';do{const result=await api('/retailers?pageSize=300'+(page?'&pageToken='+encodeURIComponent(page):''));docs.push(...(result.documents||[]));page=result.nextPageToken||'';}while(page);return docs;}
const before=await list();
const changes=before.flatMap(d=>{const old=d.fields?.area?.stringValue??'';const target=mapping.get(old);return target&&target!==old?[{id:d.name.split('/').at(-1),name:d.fields.name?.stringValue,from:old,to:target,document:d.name,updateTime:d.updateTime}]:[];});
const unresolved=before.filter(d=>!mapping.has(d.fields?.area?.stringValue??'')).map(d=>({id:d.name.split('/').at(-1),name:d.fields.name?.stringValue,area:d.fields?.area?.stringValue??''}));
const stamp=new Date().toISOString().replace(/[:.]/g,'-');
const directory='data/area-cleanup-'+stamp;await mkdir(directory,{recursive:true});
await writeFile(directory+'/before.json',JSON.stringify(before,null,2));
await writeFile(directory+'/plan.json',JSON.stringify({groups,changes,unresolved},null,2));
if(process.argv.includes('--apply')){
 if(changes.length>500)throw Error('Too many changes for one atomic commit');
 if(changes.length){const result=await api(':commit',{writes:changes.map(c=>({update:{name:c.document,fields:{area:{stringValue:c.to}}},updateMask:{fieldPaths:['area']},currentDocument:{updateTime:c.updateTime}}))});await writeFile(directory+'/commit.json',JSON.stringify(result,null,2));}
 const after=await list();await writeFile(directory+'/after.json',JSON.stringify(after,null,2));
 const byName=new Map(after.map(d=>[d.name,d]));
 if(before.length!==after.length)throw Error('Retailer count changed during verification');
 for(const old of before){const actual=byName.get(old.name);const expected=structuredClone(old.fields);const change=changes.find(c=>c.document===old.name);if(change)expected.area={stringValue:change.to};if(!actual||!isDeepStrictEqual(expected,actual.fields))throw Error('Verification mismatch: '+old.name);}
 const localPath='data/retailers.json';const originalLocal=await readFile(localPath,'utf8');await writeFile(directory+'/local-before.json',originalLocal);
 const local=JSON.parse(originalLocal);const changeById=new Map(changes.map(c=>[c.id,c]));let localUpdates=0;
 for(const retailer of local){const change=changeById.get(retailer.id);if(change){retailer.area=change.to;localUpdates++;}}
 await writeFile(localPath,JSON.stringify(local,null,2)+'\n');
 console.log(JSON.stringify({applied:true,retailers:after.length,updated:changes.length,localUpdates,backup:directory,verified:'Every retailer field matches the backup except the intended area updates',unresolved},null,2));
}else console.log(JSON.stringify({applied:false,retailers:before.length,plannedUpdates:changes.length,backup:directory,changes:changes.map(({from,to})=>({from,to})),unresolved},null,2));
