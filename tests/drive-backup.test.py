import importlib.util
import json
import pathlib
import tempfile
import unittest
import zipfile
import datetime

spec = importlib.util.spec_from_file_location('drive_backup', pathlib.Path(__file__).parents[1] / 'scripts/drive-backup.py')
backup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(backup)


class BackupTest(unittest.TestCase):
    def test_snapshot_round_trip_preserves_types_and_nested_paths(self):
        docs = {
            ('', 'retailers'): [{'name': 'p/databases/(default)/documents/retailers/a', 'fields': {'x': {'integerValue': '5'}}}],
            ('', 'testWorkspaces'): [{'name': 'p/databases/(default)/documents/testWorkspaces/u', 'fields': {}}],
            ('/testWorkspaces/u', 'runs'): [],
            ('/testWorkspaces/u/runs/r', 'entries'): [{'name': 'p/databases/(default)/documents/testWorkspaces/u/runs/r/entries/e', 'fields': {'stamp': {'timestampValue': '2026-01-01T00:00:00Z'}}}],
        }
        backup.list_collections = lambda path, _, read_time=None: {'': ['retailers', 'testWorkspaces'], '/testWorkspaces/u/runs/r': ['entries']}[path]
        backup.read_collection = lambda path, name, access, stamp: docs[path, name]
        backup.missing_owners = lambda access, read_time=None: docs['', 'testWorkspaces']
        backup.missing_runs = lambda owner, access, read_time=None: [{'name': 'p/databases/(default)/documents/testWorkspaces/u/runs/r'}]
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / 'data.zip'
            m = backup.backup('token', path)
            self.assertEqual(m['documentCount'], 3)
            self.assertEqual(backup.verify(path), m)
            with zipfile.ZipFile(path) as z:
                rows = [json.loads(x) for x in z.read('documents.jsonl').splitlines()]
            self.assertEqual(rows[0]['fields']['x']['integerValue'], '5')
            self.assertEqual(rows[-1]['fields']['stamp']['timestampValue'], '2026-01-01T00:00:00Z')

    def test_corruption_fails_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = pathlib.Path(tmp) / 'invalid.zip'
            with zipfile.ZipFile(p, 'w') as z:
                z.writestr('manifest.json', json.dumps({'sha256': 'wrong'}))
                z.writestr('documents.jsonl', b'{}')
            with self.assertRaisesRegex(RuntimeError, 'checksum'):
                backup.verify(p)

    def test_retention_only_removes_old_tagged_files_after_seven_newest(self):
        now = datetime.datetime(2026, 12, 30, tzinfo=datetime.timezone.utc)
        files = [{'id': str(i), 'createdTime': (now - datetime.timedelta(days=i)).isoformat(),
                  'appProperties': {'ctBackup': 'firestore-v1'}} for i in range(11)]
        files.append({'id': 'unrelated', 'createdTime': '2020-01-01T00:00:00Z'})
        self.assertEqual(backup.retention_candidates(files, now), ['8', '9', '10'])
        self.assertEqual(backup.retention_candidates(files[:7], now), [])


if __name__ == '__main__':
    unittest.main()
