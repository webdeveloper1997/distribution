export type VendorPurchasePayment='cash'|'credit'|'advance';
// Positive balance is payable; negative balance is money already paid ahead.
export function vendorPurchaseEffect(balancePaisa:number,amount:number,payment:VendorPurchasePayment){
 if(!Number.isSafeInteger(balancePaisa)||!Number.isSafeInteger(amount)||amount<1||amount>10000000000||!['cash','credit','advance'].includes(payment))throw Error('Check the purchase amount and payment option.');
 if(payment==='advance'&&balancePaisa>=0)throw Error('This vendor has no advance available. Choose credit purchase or Pay now.');
 const balanceAfter=balancePaisa+(payment==='cash'?0:amount);
 if(!Number.isSafeInteger(balanceAfter))throw Error('Vendor balance exceeds the money range.');
 return {balanceAfter,cashPaidPaisa:payment==='cash'?amount:0,advanceAppliedPaisa:payment==='cash'?0:Math.min(amount,Math.max(0,-balancePaisa))};
}
