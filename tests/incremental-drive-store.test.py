import hashlib
import importlib.util
import json
from pathlib import Path
import unittest
spec = importlib.util.spec_from_file_location('drive_store', Path(__file__).parents[1] / 'scripts/incremental-drive-store.py')
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
class DriveStoreTest(unittest.TestCase):
    def store(self, transport):
        return m.DriveStore('test-token', 'folder', 'checkpoint', transport)
    def test_missing_etag_rejected(self):
        with self.assertRaises(ValueError):
            self.store(lambda *args: (b'{}', {})).read_head()
    def test_reads_checkpoint_with_revision(self):
        self.assertEqual(self.store(lambda *args: (b'{"sha256":"abc"}', {'ETag': 'revision'})).read_head(), ({'sha256': 'abc'}, 'revision'))
    def test_conditional_update_preserves_revision_header(self):
        calls = []
        store = self.store(lambda *args: (calls.append(args) or (b'{}', {})))
        store.compare_and_swap_head('revision', {'sha256': 'abc'})
        self.assertEqual(calls[0][0], 'PATCH')
        self.assertEqual(calls[0][3]['If-Match'], 'revision')
        self.assertEqual(json.loads(calls[0][2]), {'sha256': 'abc'})
    def test_failed_precondition_is_propagated(self):
        def conflict(*args):
            raise OSError('412 Precondition Failed')
        with self.assertRaises(OSError):
            self.store(conflict).compare_and_swap_head('stale', {})
    def test_incremental_upload_cannot_be_selected_by_full_backup_retention(self):
        calls, content = [], b'archive'
        def transport(*args):
            calls.append(args)
            return json.dumps({'id': 'uploaded', 'size': len(content), 'md5Checksum': hashlib.md5(content).hexdigest()}).encode(), {}
        self.assertEqual(self.store(transport).put_archive(hashlib.sha256(content).hexdigest(), content), 'uploaded')
        self.assertIn(b'"ctIncremental": "v1"', calls[0][2])
        self.assertNotIn(b'"ctBackup"', calls[0][2])
    def test_bad_remote_metadata_rejected(self):
        with self.assertRaises(ValueError):
            self.store(lambda *args: (b'{"id":"a","size":0,"md5Checksum":"wrong"}', {})).put_archive(hashlib.sha256(b'archive').hexdigest(), b'archive')

class ImmutableUploadTest(unittest.TestCase):
    def test_only_verified_staging_uploads_are_published(self):
        content=b'archive'; calls=[]
        def transport(method,url,body=None,headers=None):
            calls.append((method,url,body,headers))
            if method=='POST':
                return json.dumps({'id':'staged','size':len(content),'md5Checksum':hashlib.md5(content).hexdigest()}).encode(),{}
            if method=='GET': return content,{}
            return b'{}',{}
        store=m.ImmutableDriveStore('token','folder',transport)
        self.assertEqual(store.put_archive(hashlib.sha256(content).hexdigest(),content),'staged')
        self.assertEqual([c[0] for c in calls],['POST','GET','PATCH'])
        self.assertIn(b'"ctIncremental": "staging-v1"',calls[0][2])
        self.assertEqual(json.loads(calls[2][2])['appProperties']['ctIncremental'],'v1')
    def test_corrupt_readback_never_promotes_an_archive(self):
        content=b'archive'; calls=[]
        def transport(method,url,body=None,headers=None):
            calls.append(method)
            if method=='POST': return json.dumps({'id':'staged','size':len(content),'md5Checksum':hashlib.md5(content).hexdigest()}).encode(),{}
            return b'corrupt',{}
        store=m.ImmutableDriveStore('token','folder',transport)
        with self.assertRaises(ValueError): store.put_archive(hashlib.sha256(content).hexdigest(),content)
        self.assertEqual(calls,['POST','GET'])
    def test_baseline_uses_a_separate_retention_class(self):
        content=b'archive'; calls=[]
        def transport(method,url,body=None,headers=None):
            calls.append((method,body))
            if method=='POST': return json.dumps({'id':'base','size':len(content),'md5Checksum':hashlib.md5(content).hexdigest()}).encode(),{}
            return (content if method=='GET' else b'{}'),{}
        store=m.ImmutableDriveStore('token','folder',transport)
        store.put_baseline(hashlib.sha256(content).hexdigest(),content)
        self.assertIn(b'"ctIncrementalBaseline": "staging-v1"',calls[0][1])
        self.assertEqual(json.loads(calls[-1][1])['appProperties']['ctIncrementalBaseline'],'v1')

class StagingCleanupTest(unittest.TestCase):
    def test_cleanup_keeps_published_recent_and_unrelated_files(self):
        import datetime as dt
        digest='a'*64
        def row(ident,status,created='2026-01-01T00:00:00Z',name=None):
            return {'id':ident,'name':name or 'ct-firestore-increment-'+digest[:12]+'.zip',
                    'createdTime':created,'appProperties':{'ctIncremental':status,'sha256':digest}}
        files=[row('old','staging-v1'),row('published','v1'),
               row('recent','staging-v1','2026-12-30T00:00:00Z'),row('unrelated','staging-v1',name='notes.txt')]
        deleted=[]
        def transport(method,url,body=None,headers=None):
            if method=='DELETE': deleted.append(url.split('/')[-1]);return b'{}',{}
            if 'fields=appProperties' in url:
                return json.dumps({'appProperties':{'ctIncremental':'staging-v1'}}).encode(),{}
            from urllib.parse import urlparse,parse_qs
            query=parse_qs(urlparse(url).query).get('q',[''])[0]
            return json.dumps({'files':[] if 'ctIncrementalBaseline' in query else files}).encode(),{}
        store=m.ImmutableDriveStore('token','folder',transport)
        self.assertEqual(store.cleanup_staging(dt.datetime(2026,12,31,tzinfo=dt.timezone.utc)),1)
        self.assertEqual(deleted,['old'])
    def test_rechecked_published_archive_is_never_deleted(self):
        import datetime as dt
        digest='a'*64;deleted=[]
        def transport(method,url,body=None,headers=None):
            if method=='DELETE': deleted.append(url);return b'{}',{}
            if 'fields=appProperties' in url:return b'{"appProperties":{"ctIncremental":"v1"}}',{}
            from urllib.parse import urlparse,parse_qs
            query=parse_qs(urlparse(url).query).get('q',[''])[0]
            rows=[] if 'ctIncrementalBaseline' in query else [{'id':'old','name':digest[:12]+'.zip',
                'createdTime':'2026-01-01T00:00:00Z','appProperties':{'ctIncremental':'staging-v1','sha256':digest}}]
            return json.dumps({'files':rows}).encode(),{}
        self.assertEqual(m.ImmutableDriveStore('token','folder',transport).cleanup_staging(dt.datetime(2026,12,31,tzinfo=dt.timezone.utc)),0)
        self.assertEqual(deleted,[])

if __name__ == '__main__':
    unittest.main()
