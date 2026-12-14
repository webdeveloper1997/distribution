// Inventory cost summaries are stored as integer paisa. Round decimal text so binary
// floating-point values such as 1.005 cannot round down accidentally.
export function parsePrice(value:string,allowZero=false){
 const text=value.trim();if(text.length>100||!/^\d+(\.\d*)?$/.test(text))throw Error('Enter a valid price.');
 const [whole,fraction='']=text.split('.'),paisa=BigInt(whole)*100n+BigInt((fraction+'00').slice(0,2))+(fraction.length>2&&fraction[2]>='5'?1n:0n);
 if(paisa>(10000000000n)||paisa<(allowZero?0n:1n))throw Error('Enter a price between '+(allowZero?'0':'0.01')+' and 100,000,000.');return Number(paisa);
}

// Quoted rates may contain fractions of a paisa. Keep their decimal text; only
// payable line amounts cross the integer-paisa accounting boundary.
function decimalRate(value:string){
 if(typeof value!=='string'||value.length>100||!/^\d+(\.\d*)?$/.test(value.trim()))throw Error('Enter a valid price.');
 const [whole,fraction='']=value.trim().split('.');if(fraction.length>12)throw Error('Use up to 12 decimal places for the unit price.');
 const scale=10n**BigInt(fraction.length),numerator=BigInt(whole)*scale+BigInt(fraction||'0');
 if(numerator<=0n||numerator>100000000n*scale)throw Error('Enter a positive price up to 100,000,000.');
 const unitPrice=String(BigInt(whole))+(fraction.replace(/0+$/,'')?'.'+fraction.replace(/0+$/,''):'');return {unitPrice,numerator,scale};
}
function roundedRatio(numerator:bigint,denominator:bigint){return (numerator+denominator/2n)/denominator;}
export function parseUnitPrice(value:string){const {unitPrice,numerator,scale}=decimalRate(value);return {unitPrice,pricePaisa:Number(roundedRatio(numerator*100n,scale))};}
export function preciseLineAmount(unitPrice:string,quantity:number,cartonDivisor:number){
 if(!Number.isSafeInteger(quantity)||quantity<1||!Number.isSafeInteger(cartonDivisor)||cartonDivisor<1)throw Error('Check the product quantity and carton size.');
 const {numerator,scale}=decimalRate(unitPrice),amount=Number(roundedRatio(numerator*BigInt(quantity)*100n,scale*BigInt(cartonDivisor)));
 if(!Number.isSafeInteger(amount)||amount<1||amount>10000000000)throw Error('Line total is outside the supported amount range.');return amount;
}
export function unitPriceValue(line:{unitPrice?:string;pricePaisa:number}){return line.unitPrice!==undefined?parseUnitPrice(line.unitPrice).unitPrice:String(line.pricePaisa/100);}
// Round the displayed rate only. Accounting extends the exact saved rate first.
export function formatUnitPrice(line:{unitPrice?:string;pricePaisa:number},multiply=1,divide=1){
 const {numerator,scale}=decimalRate(unitPriceValue(line));
 const paisa=roundedRatio(numerator*100n*BigInt(multiply),scale*BigInt(divide));
 return (paisa/100n).toLocaleString('en-PK')+'.'+String(paisa%100n).padStart(2,'0');
}
export function convertedUnitPrice(line:{unitPrice?:string;pricePaisa:number},multiply:number,divide:number){
 const {numerator,scale}=decimalRate(unitPriceValue(line)),top=numerator*BigInt(multiply)*1000000000000n,bottom=scale*BigInt(divide),units=roundedRatio(top,bottom),whole=units/1000000000000n,fraction=(units%1000000000000n).toString().padStart(12,'0').replace(/0+$/,'');
 return {text:String(whole).replace(/\B(?=(\d{3})+(?!\d))/g,',')+(fraction?'.'+fraction:''),approximate:top%bottom!==0n};
}
