import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile
spec = importlib.util.spec_from_file_location('runner', Path(__file__).parents[1] / 'scripts/drive-incremental.py')
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
P = 'projects/'+m.backup.PROJECT+'/databases/(default)/documents/'
T0, T1, T2 = '2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z', '2026-12-03T00:00:00Z'


def baseline(path, point=T0):
    document = {'name': P+'entries/deleted', 'updateTime': T0, 'fields': {'amount': {'integerValue': '5'}}}
    payload = (json.dumps(document)+'\n').encode()
    with zipfile.ZipFile(path, 'w') as z:
        z.writestr('manifest.json', json.dumps({'format': 'firestore-rest-documents-jsonl-v1',
            'project': m.backup.PROJECT, 'readTime': point, 'sha256': hashlib.sha256(payload).hexdigest(), 'documentCount': 1}))
        z.writestr('documents.jsonl', payload)


class Store:
    def __init__(self, content):
        self.baselines = {} if content is None else {'baseline': content}
        self.increments = {}
    def inventory(self, property_name='ctIncremental'):
        return list((self.baselines if property_name=='ctIncrementalBaseline' else self.increments).items())
    def put_archive(self, digest, content):
        self.increments[digest] = content
        return digest
    def put_baseline(self, digest, content):
        self.baselines[digest] = content
        return digest
    def get_archive(self, ident):
        return self.baselines.get(ident, self.increments.get(ident))


class RunnerTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        self.directory = Path(self.tmp.name)
        path = self.directory/'seed.zip'; baseline(path)
        self.store = Store(path.read_bytes())
        self.point, self.calls = T1, []
        self.marker = {'name': P+'backupDirty/actor~20261202', 'updateTime': T1,
            'fields': {'committedAt': {'timestampValue': T1}, 'paths': {'arrayValue': {'values': [
                {'referenceValue': P+'entries/new'}, {'referenceValue': P+'entries/deleted'}]}}}}
    def request(self, suffix, body):
        self.calls.append((suffix, body))
        if suffix==':runQuery':
            return [{'document': self.marker, 'readTime': self.point}]
        if body['documents']==[P+'backupControl/clock-read-time']:
            return [{'missing': P+'backupControl/clock-read-time', 'readTime': self.point}]
        self.assertEqual(body['readTime'], self.point)
        return [{'found': {'name': P+'entries/new', 'updateTime': T1, 'fields': {'amount': {'integerValue': '7'}}}, 'readTime': self.point},
                {'missing': P+'entries/deleted', 'readTime': self.point}]
    def test_daily_runs_never_scan_full_firestore_and_skip_unchanged_paths(self):
        with patch.object(m.backup, 'backup', side_effect=AssertionError('Unexpected full scan')):
            first = m.run(self.store, self.request, 'unused', self.directory)
            self.assertEqual(len(first['increments']), 1)
            self.point = T2; self.calls.clear()
            second = m.run(self.store, self.request, 'unused', self.directory)
        self.assertEqual(len(second['increments']), 2)
        self.assertEqual(len([body for suffix, body in self.calls if suffix==':batchGet']), 1, 'only the server clock read is needed')
        self.assertEqual(second['markerVersions'], first['markerVersions'])
    def test_missing_baseline_does_not_silently_trigger_a_full_scan(self):
        with patch.object(m.backup, 'backup', side_effect=AssertionError('Unexpected full scan')):
            with self.assertRaisesRegex(ValueError, 'Initialization'):
                m.run(Store(None), self.request, 'unused', self.directory)
        self.assertEqual(self.calls, [])
    def test_initialization_is_explicit_and_idempotent(self):
        store = Store(None)
        def export(access, path, read_time):
            self.assertEqual(read_time, T1)
            baseline(path, read_time)
            return {'documentCount': 1}
        with patch.object(m.backup, 'backup', side_effect=export) as full:
            m.run(store, self.request, 'unused', self.directory, initialize=True)
            m.run(store, self.request, 'unused', self.directory, initialize=True)
        self.assertEqual(full.call_count, 1)
        self.assertEqual(store.increments, {})
    def test_wrong_project_baseline_is_rejected(self):
        source=self.directory/'other.zip'
        with zipfile.ZipFile(self.directory/'seed.zip') as original, zipfile.ZipFile(source,'w') as archive:
            info=json.loads(original.read('manifest.json')); info['project']='other'
            payload=original.read('documents.jsonl').replace(m.backup.PROJECT.encode(),b'other')
            info['sha256']=hashlib.sha256(payload).hexdigest()
            archive.writestr('manifest.json',json.dumps(info)); archive.writestr('documents.jsonl',payload)
        with self.assertRaisesRegex(ValueError,'different Firebase project'):
            m.run(Store(source.read_bytes()), self.request, 'unused', self.directory)


if __name__=='__main__': unittest.main()
