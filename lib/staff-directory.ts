import type {AccountProfile,AccountRole} from './account-access';
import type {Entry} from './ledger';
export type StaffMember={active?:boolean;uid:string;name:string;role:AccountRole};
export function entryAuthor(entry:Pick<Entry,'createdBy'|'createdName'|'submittedBy'>,staff:StaffMember[],current?:AccountProfile){
 if(entry.submittedBy)return staff.find(s=>s.uid===entry.submittedBy)?.name||'Accountant';
 if(entry.createdName?.trim())return entry.createdName.trim();
 if(!entry.createdBy)return 'Name not recorded';
 return staff.find(member=>member.uid===entry.createdBy)?.name
  ||(current?.uid===entry.createdBy?current.name:'')||'Name not recorded';
}
