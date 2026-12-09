'use client';
import {createContext,useContext,type ReactNode} from 'react';
import {useStaffDirectory} from '@/lib/use-staff-directory';
import {entryAuthor,type StaffMember} from '@/lib/staff-directory';
import type {Entry} from '@/lib/ledger';
import {useAccount} from './auth-gate';
const StaffContext=createContext<StaffMember[]>([]);
export function useStaffMembers(){return useContext(StaffContext);}
export function StaffDirectory({children}:{children:ReactNode}){const {scope}=useAccount();const staff=useStaffDirectory(scope);return <StaffContext.Provider value={staff}>{children}</StaffContext.Provider>;}
export default function EntryAttribution({entry}:{entry:Pick<Entry,'createdBy'|'createdName'>}){const {profile}=useAccount();return <span className="entry-author">By {entryAuthor(entry,useContext(StaffContext),profile)}</span>;}
