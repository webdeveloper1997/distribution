import zipfile,xml.etree.ElementTree as E,json,re,datetime,collections,pathlib,difflib
z=zipfile.ZipFile('CUSTOMERS LEDGER (CHAUDHARY TRADERS).xlsx');ns={'m':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
s=[''.join(t.itertext()) for t in E.fromstring(z.read('xl/sharedStrings.xml')).findall('m:si',ns)] if 'xl/sharedStrings.xml' in z.namelist() else []
rows=[]
for row in E.fromstring(z.read('xl/worksheets/sheet1.xml')).findall('.//m:row',ns):
 d={re.sub(r'\d','',c.attrib['r']):(s[int(c.find('m:v',ns).text)] if c.attrib.get('t')=='s' else ''.join(c.find('m:is',ns).itertext()) if c.attrib.get('t')=='inlineStr' else c.findtext('m:v',default='',namespaces=ns)) for c in row};d={k:v for k,v in d.items() if v!=''};rows.append({'row':int(row.attrib['r']),**d})
pathlib.Path('data/ledger-raw-rows.json').write_text(json.dumps(rows,indent=2))
print('rows',len(rows),'first',rows[:4]);print('last',rows[-5:]);print('types',collections.Counter(r.get('G','') for r in rows));print('C values',sum('C'in r for r in rows));print('unexpected columns', [r for r in rows if ('E'in r or 'B'in r or 'A'in r)][:12]);print('dates',[datetime.datetime(1899,12,30)+datetime.timedelta(days=int(n)) for n in [min(r['I'] for r in rows if r.get('I','').isdigit()),max(r['I'] for r in rows if r.get('I','').isdigit())]])
