import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('incremental_reader', Path(__file__).parents[1] / 'scripts/incremental-reader.py')
reader = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reader)

T0, T1 = '2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z'
P = 'projects/p/databases/(default)/documents/'


class ReaderTest(unittest.TestCase):
    def test_journal_uses_snapshot_and_both_checkpoint_boundaries(self):
        def request(path, body):
            self.assertEqual(path, ':runQuery')
            self.assertEqual(body['readTime'], T1)
            self.assertEqual([f['fieldFilter']['op'] for f in body['structuredQuery']['where']['compositeFilter']['filters']], ['GREATER_THAN', 'LESS_THAN_OR_EQUAL'])
            return [{'document': {'name': P + 'backupJournal/j', 'fields': {
                'version': {'integerValue': '1'}, 'committedAt': {'timestampValue': T1},
                'paths': {'arrayValue': {'values': [{'stringValue': 'entries/a'}]}}}}}]
        self.assertEqual(reader.read_journal(request, 'p', T0, T1)[0]['paths'], ['entries/a'])

    def test_batch_get_batches_and_rejects_partial_results(self):
        paths = [P + 'entries/' + str(i) for i in range(101)]
        def request(path, body):
            self.assertEqual(path, ':batchGet')
            return [{'readTime': T1, 'missing': p} for p in body['documents']]
        self.assertEqual(len(reader.read_changed_documents(request, 'p', paths, T1)), 101)
        with self.assertRaisesRegex(ValueError, 'Incomplete'):
            reader.read_changed_documents(lambda *_: [], 'p', paths, T1)


if __name__ == '__main__':
    unittest.main()
