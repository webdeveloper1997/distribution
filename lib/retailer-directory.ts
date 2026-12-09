import {isCustomer} from './customers';
import type {Retailer} from './ledger';
// Deleted balances remain explicit; hidden merge sources are never counted twice.
export function retailerTotals(directory:Retailer[],balances:ReadonlyMap<string,{balance:number;buckets:number[]}>){
 let activeBalance=0,deletedBalance=0,activeCount=0,deletedCount=0,overdue90=0;
 for(const retailer of directory){if(retailer.mergedInto||isCustomer(retailer))continue;const value=balances.get(retailer.id);if(!value)throw Error('A retailer balance is missing.');if(retailer.deletedAt){deletedBalance+=value.balance;deletedCount++;}else{activeBalance+=value.balance;activeCount++;overdue90+=value.buckets[3];}}
 return {activeBalance,deletedBalance,activeCount,deletedCount,overdue90};
}
