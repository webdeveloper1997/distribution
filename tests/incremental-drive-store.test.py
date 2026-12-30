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
if __name__ == '__main__':
    unittest.main()
