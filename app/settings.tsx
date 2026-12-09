'use client';
import {ChevronRight} from 'lucide-react';
import {availableSections,isSettingsSection} from './admin-menu';
import type {AdminSection} from './app-navigation';
import {useAccount} from './auth-gate';
export default function SettingsPage({onSelect}:{onSelect:(section:AdminSection)=>void}){
 const {profile}=useAccount();
 return <nav className="settings-list" aria-label="Settings">{availableSections(profile.role).filter(section=>isSettingsSection(section.id)).map(section=><button key={section.id} onClick={()=>onSelect(section.id)}><span className="settings-item-icon"><section.icon size={23}/></span><strong>{section.label}</strong><ChevronRight size={20}/></button>)}</nav>;
}
