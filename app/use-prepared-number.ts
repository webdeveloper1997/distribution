'use client';
import {useCallback,useEffect,useRef} from 'react';
import {assignDocumentNumber} from '@/lib/numbering';
import {db} from '@/lib/firebase';
// Reserve while the user fills in the form; reusing an entry ID is idempotent.
export function usePreparedNumber(uid:string,scope:string,id:string,type:string,name:string,enabled=true){
 const pending=useRef<{key:string;value:ReturnType<typeof assignDocumentNumber>}|null>(null),key=JSON.stringify([uid,scope,id,type,name]);
 const prepare=useCallback(()=>{if(pending.current?.key===key)return pending.current.value;const value=assignDocumentNumber(db,uid,scope,id,type,name);pending.current={key,value};void value.catch(()=>{if(pending.current?.value===value)pending.current=null;});return value;},[uid,scope,id,type,name,key]);
 useEffect(()=>{if(enabled)void prepare().catch(()=>{});},[prepare,enabled]);return prepare;
}
