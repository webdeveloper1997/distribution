'use client';
import {createContext,useContext,type ReactNode} from 'react';
import {usePaymentDetails,type PaymentNumbers} from '@/lib/use-payment-details';
import type {CashAccountId} from '@/lib/cash-accounts';
import {useAccount} from './auth-gate';
const PaymentDetailsContext=createContext<PaymentNumbers>({});
export function PaymentDetailsProvider({children}:{children:ReactNode}){const {scope}=useAccount();const numbers=usePaymentDetails(scope);return <PaymentDetailsContext.Provider value={numbers}>{children}</PaymentDetailsContext.Provider>;}
export function AccountNumber({id}:{id:CashAccountId|''}){const number=useContext(PaymentDetailsContext)[id];return number?<span className="payment-account-number"><span>Account no.</span><b dir="ltr">{number}</b></span>:null;}
