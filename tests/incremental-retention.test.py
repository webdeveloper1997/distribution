import datetime as dt
import importlib.util
from pathlib import Path
import unittest
spec = importlib.util.spec_from_file_location('retention', Path(__file__).parents[1] / 'scripts/incremental-retention.py')
r = importlib.util.module_from_spec(spec)
spec.loader.exec_module(r)
NOW = dt.datetime(2026, 12, 30, tzinfo=dt.timezone.utc)
def archive(ident, kind, parent=None):
    return {'id': ident, 'kind': kind, 'previousArchiveId': parent,
            'backupClass': 'incremental-v1', 'createdTime': '2026-12-01T00:00:00Z'}
class RetentionTest(unittest.TestCase):
    def test_keeps_entire_chain_even_when_old(self):
        files = [archive('base', 'baseline'), archive('one', 'increment', 'base'),
                 archive('two', 'increment', 'one'), archive('orphan', 'increment', 'base')]
        self.assertEqual(r.candidates(files, [{'archiveId': 'two'}], NOW), ['orphan'])
    def test_missing_parent_blocks_cleanup(self):
        with self.assertRaises(ValueError):
            r.candidates([archive('one', 'increment', 'missing')], [{'archiveId': 'one'}], NOW)
    def test_cycle_blocks_cleanup(self):
        with self.assertRaises(ValueError):
            r.candidates([archive('one', 'increment', 'two'), archive('two', 'increment', 'one')], [{'archiveId': 'one'}], NOW)
    def test_recent_orphans_and_unrelated_files_are_kept(self):
        recent = dict(archive('recent', 'baseline'), createdTime='2026-12-29T00:00:00Z')
        other = dict(archive('other', 'baseline'), backupClass='other')
        self.assertEqual(r.candidates([archive('base', 'baseline'), recent, other], [{'archiveId': 'base'}], NOW), [])
if __name__ == '__main__':
    unittest.main()
