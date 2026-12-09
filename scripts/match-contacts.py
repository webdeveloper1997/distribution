import zipfile,xml.etree.ElementTree as E,json,re,difflib,pathlib
z=zipfile.ZipFile('ZIC CUSTOMER CONTACT NUMBERS.xlsx');ns={'m':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
s=[''.join(t.itertext()) for t in E.fromstring(z.read('xl/sharedStrings.xml')).findall('m:si',ns)] if 'xl/sharedStrings.xml' in z.namelist() else []
contacts=[]
for row in E.fromstring(z.read('xl/worksheets/sheet1.xml')).findall('.//m:row',ns)[1:]:
 d={re.sub(r'\d','',c.attrib['r']):(s[int(c.find('m:v',ns).text)] if c.attrib.get('t')=='s' else ''.join(c.find('m:is',ns).itertext()) if c.attrib.get('t')=='inlineStr' else c.findtext('m:v',default='',namespaces=ns)) for c in row}
 if d.get('B'):contacts.append({'row':int(row.attrib['r']),'name':d['B'].strip(),'person':d.get('C','').strip(),'phone':d.get('D','').strip()})
pathlib.Path('data/contacts-source.json').write_text(json.dumps(contacts,indent=2,ensure_ascii=False))
retailers=json.loads(pathlib.Path('data/retailers.json').read_text())
def norm(s):return re.sub('[^a-z0-9]','',s.lower())
exact=[];remaining=[]
for c in contacts:
 if not c['phone']:continue
 matches=[r for r in retailers if norm(r['name'])==norm(c['name'])]
 if len(matches)==1:exact.append({'retailerId':matches[0]['id'],'retailerName':matches[0]['name'],**c,'reason':'Unique normalized full name'})
 else:
  candidates=sorted(retailers,key=lambda r:difflib.SequenceMatcher(None,norm(r['name']),norm(c['name'])).ratio(),reverse=True)[:3]
  remaining.append({**c,'candidates':[{'id':r['id'],'name':r['name'],'score':round(difflib.SequenceMatcher(None,norm(r['name']),norm(c['name'])).ratio(),3)} for r in candidates]})
pathlib.Path('data/contact-exact-matches.json').write_text(json.dumps(exact,indent=2,ensure_ascii=False))
pathlib.Path('data/contact-review.json').write_text(json.dumps(remaining,indent=2,ensure_ascii=False))
print('Contacts',len(contacts),'with phones',sum(bool(c['phone']) for c in contacts),'unique exact',len(exact),'to review',len(remaining))
for c in remaining:print(json.dumps(c,ensure_ascii=False))
