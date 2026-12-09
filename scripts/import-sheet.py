import zipfile,xml.etree.ElementTree as E,json,re,pathlib
z=zipfile.ZipFile('CUSTOMER BALANCE ON 20-10-2026.xlsx');ns={'m':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
s=[''.join(t.itertext()) for t in E.fromstring(z.read('xl/sharedStrings.xml')).findall('m:si',ns)]
retailers=[]
for row in E.fromstring(z.read('xl/worksheets/sheet1.xml')).findall('.//m:row',ns)[1:]:
 d={re.sub(r'\d','',c.attrib['r']):(s[int(c.find('m:v',ns).text)] if c.attrib.get('t')=='s' else c.findtext('m:v',default='',namespaces=ns)) for c in row}
 if not d.get('C'):continue
 buckets=[round(float(d.get(c) or 0)*100) for c in 'DEFG'];total=round(float(d.get('H') or 0)*100)
 assert sum(buckets)==total,(d['C'],buckets,total)
 retailers.append({'id':'r'+row.attrib['r'],'name':d['C'].strip(),'area':next(iter(re.findall(r'\(([^)]+)\)',d['C'])),'').strip(),'phone':'','location':'','opening':buckets,'asOf':'2026-10-20'})
pathlib.Path('data').mkdir(exist_ok=True)
pathlib.Path('data/retailers.json').write_text(json.dumps(retailers,ensure_ascii=False,indent=2))
print(len(retailers),'retailers; total PKR',sum(sum(r['opening']) for r in retailers)/100)
