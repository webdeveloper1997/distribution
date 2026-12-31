"""Real local capture -> baseline -> increment -> source comparison drill."""
import importlib.util
import os
from pathlib import Path
import subprocess
import tempfile
import urllib.parse
if os.environ.get('FIRESTORE_EMULATOR_HOST') != '127.0.0.1:18080':
    raise RuntimeError('This drill only runs inside the local demo emulator')
spec=importlib.util.spec_from_file_location('runner',Path(__file__).parents[1]/'scripts/drive-incremental.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
m.backup.PROJECT='demo-recovery'
m.backup.ROOT='http://127.0.0.1:18080/v1/projects/demo-recovery/databases/(default)/documents'
# The emulator rejects historical readTime on showMissing listings (even valid
# timestamps) with "Only timestamps past epoch". Discovery is stable in this
# synthetic drill: no source writer runs during either full snapshot. Keep
# production requests pinned, and verify that API separately in live preflight.
real_request=m.backup.request
def emulator_request(url,*args,**kwargs):
    if url.startswith(m.backup.ROOT) and 'showMissing=true' in url:
        parsed=urllib.parse.urlsplit(url)
        query=urllib.parse.parse_qs(parsed.query);query.pop('readTime',None)
        url=urllib.parse.urlunsplit(parsed._replace(query=urllib.parse.urlencode(query,doseq=True)))
    return real_request(url,*args,**kwargs)
m.backup.request=emulator_request

class Store:
    def __init__(self): self.baselines={};self.increments={}
    def inventory(self,property_name='ctIncremental'):
        return list((self.baselines if property_name=='ctIncrementalBaseline' else self.increments).items())
    def put_baseline(self,digest,content): self.baselines[digest]=content;return digest
    def put_archive(self,digest,content): self.increments[digest]=content;return digest
    def get_archive(self,ident): return self.baselines.get(ident,self.increments.get(ident))
store=Store()
def request(suffix,body): return m.backup.request(m.backup.ROOT+suffix,'owner',body)
def fixture(phase):
    subprocess.run(['node','--import','tsx','tests/capture-e2e-fixture.ts',phase],check=True,
                   env={**os.environ,'NEXT_PUBLIC_INCREMENTAL_CAPTURE':'true'})
with tempfile.TemporaryDirectory() as directory:
    fixture('before')
    m.run(store,request,'owner',Path(directory),initialize=True)
    fixture('after')
    head=m.run(store,request,'owner',Path(directory),check_source=True)
    assert len(head['increments'])==1
    state,digest,time,_=m.fmt.read_baseline(Path(directory)/'baseline.zip')
    state,_,_=m.fmt.apply_increment(state,digest,time,Path(directory)/'increment.zip')
    business_names=set(m.business_fields(state))
    assert 'projects/demo-recovery/databases/(default)/documents/testWorkspaces/capture-e2e-orphan/runs/r/retailerTags/orphan' in business_names
    writes=m.fmt.prepare_restore_writes({name:state[name] for name in business_names},'demo-recovery','demo-recovery-restore')
    target='http://127.0.0.1:18080/v1/projects/demo-recovery-restore/databases/(default)/documents'
    m.backup.request('http://127.0.0.1:18080/emulator/v1/projects/demo-recovery-restore/databases/(default)/documents','owner',method='DELETE')
    for offset in range(0,len(writes),400):
        m.backup.request(target+':commit','owner',{'writes':writes[offset:offset+400]})
    deleted='projects/demo-recovery-restore/databases/(default)/documents/retailerTags/capture-e2e-delete'
    names=[w['update']['name'] for w in writes]+[deleted]
    result=[]
    for offset in range(0,len(names),100):
        result.extend(m.backup.request(target+':batchGet','owner',{'documents':names[offset:offset+100]}))
    actual={item['found']['name']:item['found'].get('fields',{}) for item in result if 'found' in item}
    expected={w['update']['name']:w['update'].get('fields',{}) for w in writes}
    assert actual==expected
    assert [item['missing'] for item in result if 'missing' in item]==[deleted]
    print('PASS: restored and compared',len(writes),'business documents in a separate isolated project, including the deletion.')
    print('PASS: real SDK capture, initial baseline, edits, creation, deletion, immutable publication and source comparison.')
