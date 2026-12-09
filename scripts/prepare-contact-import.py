import json,re,pathlib,collections
base=pathlib.Path('data');exact=json.loads((base/'contact-exact-matches.json').read_text());review=json.loads((base/'contact-review.json').read_text());live=json.loads((base/'retailers-before-phones.json').read_text())['documents'];byid={d['name'].split('/')[-1]:d for d in live}
def phone(v):return re.sub(r'\D','',v)
def valid(v):return bool(re.fullmatch(r'03\d{9}',phone(v)))
updates=[];unresolved=[]
for m in exact:
 if not valid(m['phone']):unresolved.append({**m,'status':'Invalid phone length','reason':'Source number is not an 11-digit Pakistan mobile number. No digits inferred.'});continue
 target=byid[m['retailerId']];existing=target['fields'].get('phone',{}).get('stringValue','')
 if existing.strip():unresolved.append({**m,'status':'Existing phone preserved','existingPhone':existing});continue
 updates.append({**m,'phone':phone(m['phone']),'sourcePhone':m['phone'],'updateTime':target['updateTime']})
# Two identical EFI contact rows have the same owner and phone; the balance sheet also has exactly two EFI accounts.
efi=[c for c in review if c['name'].lstrip(':').strip()=='EFI Auto Garage']
assert len(efi)==2 and len({(c['person'],phone(c['phone'])) for c in efi})==1
ids=['r120','r291']
for c,rid in zip(efi,ids):
 assert byid[rid]['fields']['name']['stringValue']=='EFI Auto Garage'
 assert not byid[rid]['fields']['phone']['stringValue']
 updates.append({'retailerId':rid,'retailerName':'EFI Auto Garage',**{k:v for k,v in c.items() if k!='candidates'},'phone':phone(c['phone']),'sourcePhone':c['phone'],'reason':'Two identical contact rows, same person and number, corresponding to two exact-name balance accounts; accounts remain separate.','updateTime':byid[rid]['updateTime']})
for c in review:
 if c in efi:continue
 status='Invalid phone length' if not valid(c['phone']) else 'Ambiguous similar name' if c['row'] in [171,189,234,289,324] else 'No reliable retailer match'
 reasons={171:'Insaf Auto (PWD) also appears separately in the contacts at row 160; New Insaaf may be a different shop.',189:'Al-Rehman Auto (Swaan Camp) has its own exact contact at row 195 with a different person and phone.',234:'M.A Auto and Mian Auto are different names; no evidence they are the same shop.',289:'Golra Shareef has a separate contact row 77; the Golra phone also appears against Malik Autos in Sitara Market.',324:'Punjab Generator (Peer-Wahdai) has a separate row 325; 26 Number is a different area.'}
 unresolved.append({**c,'status':status,'reason':reasons.get(c['row'],'Insufficient name/area evidence to assign this contact safely.' if valid(c['phone']) else 'Source number is not an 11-digit Pakistan mobile number. No digits inferred.')})
assert len(updates)==len({u['retailerId'] for u in updates})
assert all(valid(u['phone']) for u in updates)
assert len(updates)+len(unresolved)==165
(base/'contact-import-plan.json').write_text(json.dumps(updates,indent=2,ensure_ascii=False));(base/'contact-import-unresolved.json').write_text(json.dumps(unresolved,indent=2,ensure_ascii=False))
lines=['# Phone import review','','Source: ZIC CUSTOMER CONTACT NUMBERS.xlsx, first worksheet. Only phone fields are updated.','',f'- {len(updates)} retailer phone numbers approved by exact normalized name matching.',f'- {len(unresolved)} contact rows left unresolved. Blank source phone cells never clear existing values.','- The two EFI accounts stay separate and use the same phone from two identical source contact rows.','','## Unresolved contacts','','| Contact row | Contact name | Phone as supplied | Status | Reason |','|---|---|---|---|---|']
for u in sorted(unresolved,key=lambda x:x['row']):lines.append('| '+' | '.join(str(u.get(k,'' )).replace('|','/') for k in ['row','name','phone','status','reason'])+' |')
lines+=['','## Applied mapping','','| Balance account | Retailer | Contact row | Phone |','|---|---|---|---|']
for u in sorted(updates,key=lambda x:int(x['retailerId'][1:])):lines.append(f"| {u['retailerId']} | {u['retailerName']} | {u['row']} | {u['phone']} |")
pathlib.Path('CONTACT_IMPORT_REVIEW.md').write_text('\n'.join(lines)+'\n')
print('Ready to update',len(updates),'retailers;',len(unresolved),'source contacts unresolved:',dict(collections.Counter(u['status'] for u in unresolved)))
