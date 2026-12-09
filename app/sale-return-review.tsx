'use client';
import {useEffect,useState} from 'react';
import {doc,getDoc} from '@/lib/firestore';
import {db} from '@/lib/firebase';
import {money,type Entry} from '@/lib/ledger';
import {cashAccountName} from '@/lib/cash-accounts';
import {hasAdminPermissions} from '@/lib/account-access';
import {reviewReturn} from '@/lib/sale-return-writes';
import {freshBalanceContext} from '@/lib/settlement-writes';
import type {ReturnDetails} from '@/lib/sale-return';
import {useAccount} from './auth-gate';
export default function SaleReturnReview({entry,controls=false}:{entry:Entry;controls?:boolean}){
 const {profile}=useAccount(),manage=hasAdminPermissions(profile.role),[details,setDetails]=useState<ReturnDetails|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{let active=true;setDetails(null);setError('');if(manage)void getDoc(doc(db,'saleReturnDetails',entry.id)).then(s=>{if(active&&s.exists())setDetails(s.data() as ReturnDetails);}).catch(()=>{if(active)setError('Return cost details unavailable. Reconnect before approval.');});return()=>{active=false;};},[entry.id,manage]);
 const info=entry.returnInfo;if(!info)return null;
 async function review(decision:'approved'|'cancelled'){if(busy||!confirm(decision==='approved'?'Approve this return and confirm its stock, credit or refund?':'Cancel this return and remove its provisional effects?'))return;setBusy(true);setError('');try{await reviewReturn(db,profile.uid,entry,decision,decision==='approved'?await freshBalanceContext(db,entry):undefined);}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 return <div className="return-review-details"><p><b>{info.productName}</b> · {info.quantityPieces} pieces · {info.condition==='resellable'?'Back into stock':'Damaged — no sellable stock'}</p><p>{info.settlement==='credit'?'Account credit':`${entry.status==='approved'?'Refund paid':'Refund requested'} · ${cashAccountName(info.refundAccount)}`}</p>{entry.note&&<p>Reason: {entry.note}</p>}{manage&&details&&<><p>Stock cost: {info.sourceSaleId?'Original invoice FIFO cost':`Rs ${money(details.stockCostPaisa??0)} total`}</p>{details.newProduct&&<p>New product · {details.newProduct.piecesPerCarton} pieces/carton{details.newProduct.volumeMl?` · ${details.newProduct.volumeMl/1000} L/bottle`:''} · check catalogue before approving.</p>}</>}{error&&<p className="alert" role="alert">{error}</p>}{controls&&manage&&entry.status==='pending'&&<div className="review-actions"><button className="secondary small" disabled={busy||!details} onClick={()=>void review('approved')}>Approve return</button><button className="text-button danger-text" disabled={busy} onClick={()=>void review('cancelled')}>Cancel return</button></div>}</div>;
}
