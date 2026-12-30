import importlib.util
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
import zipfile

spec = importlib.util.spec_from_file_location('increment', Path(__file__).parents[1] / 'scripts/incremental-format.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

P = 'projects/p/databases/(default)/documents/'
T0, T1, T2 = '2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z', '2026-12-03T00:00:00Z'


def doc(name, value, t=T1):
    return {'name': P + name, 'fields': {'amount': {'integerValue': str(value)}}, 'updateTime': t}


class IncrementTest(unittest.TestCase):
    def test_create_update_delete_and_chain_order(self):
        with tempfile.TemporaryDirectory() as tmp:
            baseline = 'a' * 64
            m, b = module.build_increment('p', baseline, T0, T1, [doc('entries/a', 5), doc('cash/b', 10)], [P + 'retailers/z'])
            p1 = Path(tmp) / 'one.zip'
            _, _, digest = module.write_increment(p1, m, b)
            state, h, t = module.apply_increment({P + 'retailers/z': doc('retailers/z', 2)}, baseline, T0, p1)
            self.assertNotIn(P + 'retailers/z', state)
            self.assertEqual(state[P + 'entries/a']['fields']['amount']['integerValue'], '5')
            m, b = module.build_increment('p', digest, T1, T2, [doc('cash/b', 20, T2)], [P + 'entries/a'])
            p2 = Path(tmp) / 'two.zip'
            module.write_increment(p2, m, b)
            with self.assertRaisesRegex(ValueError, 'chain'):
                module.apply_increment({}, baseline, T0, p2)
            state, _, _ = module.apply_increment(state, h, t, p2)
            self.assertNotIn(P + 'entries/a', state)
            self.assertEqual(state[P + 'cash/b']['fields']['amount']['integerValue'], '20')

    def test_rejects_wrong_project_conflicts_and_future_document(self):
        for docs, deleted in [([doc('entries/a', 1)], [P + 'entries/a']), ([doc('entries/a', 1, T2)], []),
                              ([{'name': 'projects/other/databases/(default)/documents/x/y', 'updateTime': T1}], [])]:
            with self.assertRaises(ValueError):
                module.build_increment('p', 'a' * 64, T0, T1, docs, deleted)

    def test_tampering_and_missing_time_are_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'bad.zip'
            manifest, body = module.build_increment('p', 'a' * 64, T0, T1, [], [])
            with zipfile.ZipFile(path, 'w') as z:
                z.writestr('manifest.json', json.dumps(manifest))
                z.writestr('changes.json', body + b' ')
            with self.assertRaisesRegex(ValueError, 'checksum'):
                module.verify_increment(path)
        with self.assertRaises(ValueError):
            module.build_increment('p', 'a' * 64, T0, '2026-12-02T00:00:00', [], [])

    def test_timestamp_only_journal_assembly_fails_closed(self):
        with self.assertRaisesRegex(RuntimeError, 'unsafe'):
            module.build_from_journal('p', 'a' * 64, T0, T1, [], lambda *_: self.fail('No read should run'))

    def test_firestore_journal_decoding_and_snapshot_results_are_checked(self):
        event = {'name': P + 'backupJournal/e', 'fields': {'version': {'integerValue': '1'},
                 'committedAt': {'timestampValue': T1}, 'paths': {'arrayValue': {'values': [{'stringValue': 'cash/b'}]}}}}
        self.assertEqual(module.decode_journal_document(event, 'p'), {'version': 1, 'committedAt': T1, 'paths': ['cash/b']})
        found = {'found': doc('cash/b', 5), 'readTime': T1}
        missing = {'missing': P + 'entries/a', 'readTime': T1}
        result = module.normalize_batch_results('p', [P + 'cash/b', P + 'entries/a'], [missing, found], T1)
        self.assertIsNone(result[P + 'entries/a'])
        with self.assertRaisesRegex(ValueError, 'Incomplete'):
            module.normalize_batch_results('p', [P + 'cash/b', P + 'entries/a'], [found], T1)
        with self.assertRaisesRegex(ValueError, 'duplicate'):
            module.normalize_batch_results('p', [P + 'cash/b'], [found, found], T1)
        with self.assertRaisesRegex(ValueError, 'read time'):
            module.normalize_batch_results('p', [P + 'cash/b'], [found], T2)

    def test_restore_remaps_internal_nested_references_without_mutating_source(self):
        original = {'name': P + 'a/b', 'fields': {'nested': {'arrayValue': {'values': [
            {'referenceValue': P + 'retailers/r'}, {'referenceValue': 'projects/other/databases/(default)/documents/a/b'}]}}},
            'updateTime': T1}
        writes = module.prepare_restore_writes({original['name']: original}, 'p', 'demo')
        target = 'projects/demo/databases/(default)/documents/'
        self.assertEqual(writes[0]['update']['name'], target + 'a/b')
        refs = writes[0]['update']['fields']['nested']['arrayValue']['values']
        self.assertEqual(refs[0]['referenceValue'], target + 'retailers/r')
        self.assertEqual(refs[1]['referenceValue'], 'projects/other/databases/(default)/documents/a/b')
        self.assertEqual(original['fields']['nested']['arrayValue']['values'][0]['referenceValue'], P + 'retailers/r')
        self.assertNotIn('updateTime', writes[0]['update'])

    def test_marker_versions_are_integrity_protected_in_the_archive(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / 'marker.zip'
            versions = {P + 'backupDirty/staff': T1}
            manifest, payload = module.build_increment('p', 'a' * 64, T0, T1, [], [], versions)
            module.write_increment(p, manifest, payload)
            read_manifest, changes, _ = module.verify_increment(p)
            self.assertEqual(changes['markerVersions'], versions)
            self.assertEqual(read_manifest['markerCount'], 1)
            with self.assertRaises(ValueError):
                module.build_increment('p', 'a' * 64, T0, T1, [], [], {P + 'entries/a': T1})

    def test_dirty_chain_rejects_marker_loss_and_backwards_versions(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp) / 'base.zip'
            record = doc('backupDirty/staff', 1, T0)
            raw = module.canonical(record) + b'\n'
            manifest = {'format': 'firestore-rest-documents-jsonl-v1', 'project': 'p', 'readTime': T0,
                        'documentCount': 1, 'sha256': hashlib.sha256(raw).hexdigest()}
            with zipfile.ZipFile(base, 'w') as z:
                z.writestr('manifest.json', json.dumps(manifest))
                z.writestr('documents.jsonl', raw)
            base_hash = hashlib.sha256(base.read_bytes()).hexdigest()
            inc = Path(tmp) / 'inc.zip'
            m, b = module.build_increment('p', base_hash, T0, T1, [], [], {P + 'backupDirty/staff': T1})
            module.write_increment(inc, m, b)
            self.assertEqual(module.verify_dirty_chain(base, [inc])['markerVersions'], {P + 'backupDirty/staff': T1})
            m, b = module.build_increment('p', base_hash, T0, T1, [], [], {})
            module.write_increment(inc, m, b)
            with self.assertRaisesRegex(ValueError, 'missing'):
                module.verify_dirty_chain(base, [inc])


if __name__ == '__main__':
    unittest.main()
