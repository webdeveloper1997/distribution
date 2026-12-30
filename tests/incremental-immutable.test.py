import importlib.util
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
import zipfile
spec = importlib.util.spec_from_file_location('immutable', Path(__file__).parents[1] / 'scripts/incremental-immutable.py')
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
class Store:
    def __init__(self): self.objects = {}; self.crash = False
    def inventory(self): return list(self.objects.items())
    def put_archive(self, digest, content):
        self.objects[digest] = content
        if self.crash: raise OSError('job stopped after upload')
        return digest
    def get_archive(self, ident): return self.objects[ident]
class ImmutableTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        self.baseline = Path(self.tmp.name)/'base.zip'
        payload = b''
        manifest = {'format': 'firestore-rest-documents-jsonl-v1', 'project': 'p',
                    'readTime': '2026-12-01T00:00:00Z', 'documentCount': 0,
                    'sha256': hashlib.sha256(payload).hexdigest()}
        with zipfile.ZipFile(self.baseline, 'w') as z:
            z.writestr('manifest.json', json.dumps(manifest)); z.writestr('documents.jsonl', payload)
        self.store = Store(); self.head = m.recover(self.baseline, [])
    def increment(self, name='one', deleted=None):
        manifest, payload = m.fmt.build_increment('p', self.head['sha256'], self.head['readTime'],
            '2026-12-02T00:00:00Z', [], deleted or [], {})
        path = Path(self.tmp.name)/(name+'.zip'); m.fmt.write_increment(path, manifest, payload)
        return path
    def test_success_and_duplicate_identical_upload(self):
        path = self.increment(); head = m.publish(path, self.baseline, self.store, self.head)
        self.assertNotEqual(head['sha256'], self.head['sha256'])
        content = path.read_bytes()
        self.assertEqual(m.recover(self.baseline, [('a', content), ('b', content)]), head)
    def test_crash_after_upload_is_recovered_without_mutable_checkpoint(self):
        path = self.increment(); self.store.crash = True
        with self.assertRaises(OSError): m.publish(path, self.baseline, self.store, self.head)
        recovered = m.recover(self.baseline, self.store.inventory())
        self.assertEqual(recovered['sha256'], hashlib.sha256(path.read_bytes()).hexdigest())
    def test_fork_stops_recovery(self):
        one = self.increment(); two = self.increment('two', ['projects/p/databases/(default)/documents/entries/a'])
        with self.assertRaisesRegex(ValueError, 'fork'):
            m.recover(self.baseline, [('a', one.read_bytes()), ('b', two.read_bytes())])
    def test_corrupt_archive_stops_recovery(self):
        with self.assertRaises(zipfile.BadZipFile): m.recover(self.baseline, [('bad', b'bad')])
    def test_missing_parent_stops_recovery(self):
        self.head = dict(self.head, sha256='a'*64)
        path = self.increment()
        with self.assertRaisesRegex(ValueError, 'Missing parent'):
            m.recover(self.baseline, [('a', path.read_bytes())])
if __name__ == '__main__': unittest.main()
