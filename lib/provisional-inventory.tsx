'use client';
import {createContext,useContext,useMemo,type ReactNode} from 'react';
import type {Entry} from './ledger';
import {pendingStock} from './provisional-stock';
const Context=createContext({stock:new Map() as ReturnType<typeof pendingStock>,ready:true});
export function ProvisionalInventory({entries,ready,children,incoming}:{incoming?:Parameters<typeof pendingStock>[1];entries:Entry[];ready:boolean;children:ReactNode}){const value=useMemo(()=>({stock:pendingStock(entries,incoming),ready}),[entries,ready,incoming]);return <Context.Provider value={value}>{children}</Context.Provider>;}
export function useProvisionalStock(){return useContext(Context);}
