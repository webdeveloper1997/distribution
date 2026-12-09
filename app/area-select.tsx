import {selectableAreas,type RouteCatalog} from '@/lib/route-management';
export default function AreaSelect({catalog,value,onChange,disabled=false}:{catalog:RouteCatalog;value:string;onChange:(value:string)=>void;disabled?:boolean}){
 return <label>Area<select value={value} disabled={disabled} onChange={e=>onChange(e.target.value)}><option value="">No area</option>{selectableAreas(catalog).map(area=><option key={area.id} value={area.name}>{area.name}</option>)}</select></label>;
}
