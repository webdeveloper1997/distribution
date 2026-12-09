import json,re,datetime,decimal,collections,pathlib,hashlib
P=pathlib.Path('data');rows=json.loads((P/'ledger-raw-rows.json').read_text());retailers=json.loads((P/'retailers.json').read_text())
def cents(v):return int((decimal.Decimal(v or '0')*100).quantize(decimal.Decimal('1')))
def norm(s):return re.sub('[^a-z0-9]','',s.lower())
sections=[];group='';current=None;subtotal=[];total=None
for r in rows[1:]:
 if r.get('A')=='TOTAL':total=r;continue
 if 'B'in r:
  if r['B'].startswith('Total '):
   subtotal.append(r)
   if current and current['level']=='B':current['totalRow']=r['row'];current['reportedDebit']=cents(r.get('O'));current['reportedCredit']=cents(r.get('Q'));current['reportedClosing']=cents(r.get('S'));current=None
  else:group=r['B'];current=None
 if 'C'in r:
  if r['C'].startswith('Total '):
   assert current is not None,r
   current['totalRow']=r['row'];current['reportedDebit']=cents(r.get('O'));current['reportedCredit']=cents(r.get('Q'));current['reportedClosing']=cents(r.get('S'));current=None
  else:
   current={'sourceName':r['C'],'group':group,'sourceRow':r['row'],'level':'C','transactions':[]};sections.append(current)
 if r.get('G'):
  if current is None:current={'sourceName':group,'group':group,'sourceRow':r['row'],'level':'B','transactions':[]};sections.append(current)
  date=(datetime.date(1899,12,30)+datetime.timedelta(days=int(r['I']))).isoformat()
  current['transactions'].append({'row':r['row'],'date':date,'type':r['G'],'reference':r.get('K',''),'account':r.get('M',''),'debit':cents(r.get('O')),'credit':cents(r.get('Q')),'balance':cents(r.get('S'))})
checks=[];unmatched=[];matched=[]
for section in sections:
 tx=section['transactions'];assert tx,section
 section['id']='ct-20261020-row'+str(section['sourceRow']);section['sourceFile']='CUSTOMERS LEDGER (CHAUDHARY TRADERS).xlsx';section['sourceSheet']='Sheet1';section['startDate']=min(t['date'] for t in tx);section['endDate']=max(t['date'] for t in tx)
 previous=0
 for t in tx:
  if previous+t['debit']-t['credit']!=t['balance']:checks.append({'section':section['sourceName'],'row':t['row'],'expected':previous+t['debit']-t['credit'],'reported':t['balance']})
  previous=t['balance']
 assert sum(t['debit'] for t in tx)==section['reportedDebit'],section
 assert sum(t['credit'] for t in tx)==section['reportedCredit'],section
 assert tx[-1]['balance']==section['reportedClosing'],section
 candidates=[r for r in retailers if norm(r['name'])==norm(section['sourceName'])]
 section['retailerIds']=[];section['matchReason']='No unique exact normalized name'
 if len(candidates)==1:section['retailerIds']=[candidates[0]['id']];section['matchReason']='Unique normalized name'
 elif len(candidates)>1:
  closing=[r for r in candidates if sum(r['opening'])==section['reportedClosing']]
  if len(closing)==1:section['retailerIds']=[closing[0]['id']];section['matchReason']='Duplicate name disambiguated by exact closing/opening balance'
 if section['retailerIds']:matched.append(section)
 else:unmatched.append(section)
assert sum(len(s['transactions']) for s in sections)==sum(bool(r.get('G')) for r in rows[1:])
assert sum(s['reportedDebit'] for s in sections)==cents(total['O'])
assert sum(s['reportedCredit'] for s in sections)==cents(total['Q'])
assert sum(s['reportedClosing'] for s in sections)==cents(total['S'])
(P/'ledger-history-import.json').write_text(json.dumps(sections,indent=2,ensure_ascii=False));(P/'ledger-history-checks.json').write_text(json.dumps(checks,indent=2))
print('Sections',len(sections),'transactions',sum(len(s['transactions']) for s in sections),'matched sections',len(matched),'retailers',len({rid for s in matched for rid in s['retailerIds']}),'unmatched',len(unmatched),'row reconciliation issues',len(checks))
print('Totals PKR debit/credit/closing:',total['O'],total['Q'],total['S'])
print('Duplicate names',[(name,n)for name,n in collections.Counter(s['sourceName'] for s in sections).items() if n>1])
for s in unmatched:print('UNMATCHED',s['sourceRow'],s['sourceName'],s['reportedClosing']/100)
for s in matched:
 if s['matchReason'].startswith('Duplicate'):print('RESOLVED DUP',s['sourceRow'],s['sourceName'],s['retailerIds'],s['reportedClosing']/100)
print('CHECKS',checks[:8]);print('Missing retailers',[(r['id'],r['name'])for r in retailers if r['id'] not in {rid for s in matched for rid in s['retailerIds']}])
