import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('incremental_reader', Path(__file__).parents[1] / 'scripts/incremental-reader.py')
reader = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reader)

T0, T1 = '2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z'
P = 'projects/p/databases/(default)/documents/'


class ReaderTest(unittest.TestCase):
    def test_timestamp_only_journal_query_fails_closed(self):
        with self.assertRaisesRegex(RuntimeError, 'unsafe'):
            reader.read_journal(lambda *_: self.fail('No query should run'), 'p', T0, T1)

    def test_batch_get_batches_and_rejects_partial_results(self):
        paths = [P + 'entries/' + str(i) for i in range(101)]
        def request(path, body):
            self.assertEqual(path, ':batchGet')
            return [{'readTime': T1, 'missing': p} for p in body['documents']]
        self.assertEqual(len(reader.read_changed_documents(request, 'p', paths, T1)), 101)
        with self.assertRaisesRegex(ValueError, 'Incomplete'):
            reader.read_changed_documents(lambda *_: [], 'p', paths, T1)

    def test_dirty_marker_query_does_not_filter_on_server_timestamp(self):
        def request(path, body):
            self.assertEqual(path, ':runQuery')
            self.assertEqual(body['readTime'], T1)
            self.assertNotIn('where', body['structuredQuery'])
            return []
        self.assertEqual(reader.read_dirty_markers(request, T0, T1), [])


if __name__ == '__main__':
    unittest.main()
