'use client';
import type {StockLocation} from '@/lib/stock-locations';
export default function StockLocationSelect({value,onChange,label='Stock location'}:{value:StockLocation;onChange:(value:StockLocation)=>void;label?:string}){
 return <label className="stock-location-select">{label}<select aria-label={label} value={value} onChange={e=>onChange(e.target.value as StockLocation)}><option value="warehouse">Warehouse</option><option value="office">Office</option></select></label>;
}
