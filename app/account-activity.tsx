'use client';
import {useEffect,useState} from 'react';
import {collection,onSnapshot} from '@/lib/firestore';
import {db} from '@/lib/firebase';
import {formatPresenceTime} from '@/lib/account-presence';
import {canViewAccountActivity,roleLabel} from '@/lib/account-access';
import {useAccount} from './auth-gate';
import {useStaffMembers} from './entry-attribution';
export default function AccountActivity(){
 const {profile}=useAccount(),staff=useStaffMembers();
 const [records,setRecords]=useState<Record<string,unknown>>({}),[loaded,setLoaded]=useState(false),[cached,setCached]=useState(true),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  if(!canViewAccountActivity(profile.role))return;
  setError('');return onSnapshot(collection(db,'accountPresence'),{includeMetadataChanges:true},snapshot=>{setRecords(Object.fromEntries(snapshot.docs.filter(doc=>!doc.metadata.hasPendingWrites).map(doc=>[doc.id,doc.data().lastSeenAt])));setCached(snapshot.metadata.fromCache);setLoaded(true);setError('');},()=>{setError('Account activity unavailable. Reconnect and retry.');setLoaded(true);});
 },[profile.role,attempt]);
 if(!canViewAccountActivity(profile.role))return null;
 return <section className="account-activity" aria-label="Account activity"><p className="input-hint">Last confirmed app connection. Updates about every 5 minutes while the app is open. Times are in Pakistan time.</p>{cached&&loaded&&<p className="quiet">Saved activity · reconnect to refresh.</p>}{error&&<p role="alert" className="alert">{error}<button className="text-button" onClick={()=>setAttempt(n=>n+1)}>Retry</button></p>}<table><thead><tr><th>Account</th><th>Last online</th></tr></thead><tbody>{staff.filter(member=>member.active!==false).sort((a,b)=>a.name.localeCompare(b.name)).map(member=><tr key={member.uid}><td><strong>{member.name}</strong><small>{roleLabel(member.role)}</small></td><td data-label="Last online">{!loaded?'Loading…':formatPresenceTime(records[member.uid])}</td></tr>)}</tbody></table>{!staff.length&&<p className="quiet">Account names are loading. Reconnect if they do not appear.</p>}</section>;
}
