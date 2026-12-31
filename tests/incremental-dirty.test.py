import importlib.util
import json
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('dirty', Path(__file__).parents[1] / 'scripts/incremental-dirty.py')
dirty = importlib.util.module_from_spec(spec)
spec.loader.exec_module(dirty)
P = 'projects/p/databases/(default)/documents/'
T0, T1 = '2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z'


def marker(uid, paths):
    return {'name': P + 'backupDirty/' + uid, 'updateTime': T1, 'fields': {
        'committedAt': {'timestampValue': T1},
        'paths': {'arrayValue': {'values': [{'stringValue': p} for p in paths]}}}}


class DirtyTest(unittest.TestCase):
    def test_distinct_submicrosecond_versions_are_not_coalesced(self):
        row = marker('one', ['entries/a'])
        row['updateTime'] = '2026-12-01T00:00:00.000000002Z'
        row['fields']['committedAt']['timestampValue'] = row['updateTime']
        seen = []
        def read(paths, time):
            seen.extend(paths)
            return {path: None for path in paths}
        dirty.plan('p', 'a'*64, '2026-12-01T00:00:01Z', T1, [row],
                   {P+'backupDirty/one':'2026-12-01T00:00:00.000000001Z'}, read)
        self.assertEqual(seen, [P+'entries/a'])

    def test_typed_document_reference_is_read_as_business_path(self):
        row = marker('one', ['entries/a'])
        row['fields']['paths']['arrayValue']['values'] = [{'referenceValue': P + 'entries/a'}]
        seen = []
        def read(paths, time):
            seen.extend(paths)
            return {path: None for path in paths}
        dirty.plan('p', 'a'*64, T0, T1, [row], {}, read)
        self.assertEqual(seen, [P + 'entries/a'])

    def test_cross_project_document_reference_is_rejected(self):
        row = marker('one', ['entries/a'])
        row['fields']['paths']['arrayValue']['values'] = [{'referenceValue': 'projects/other/databases/(default)/documents/entries/a'}]
        with self.assertRaises(ValueError):
            dirty.plan('p', 'a'*64, T0, T1, [row], {}, lambda paths, time: {})

    def test_shared_paths_are_deduplicated_and_deletions_are_recorded(self):
        docs = [marker('one', ['entries/a', 'entries/b']), marker('two', ['entries/b'])]
        def read(paths, time):
            self.assertEqual(time, T1)
            self.assertEqual(paths, [P + 'entries/a', P + 'entries/b'])
            return {P + 'entries/a': {'name': P + 'entries/a', 'updateTime': T1, 'fields': {}}, P + 'entries/b': None}
        manifest, payload, versions = dirty.plan('p', 'a' * 64, T0, T1, docs, {}, read)
        self.assertEqual(manifest['documentCount'], 1)
        self.assertEqual(json.loads(payload)['deleted'], [P + 'entries/b'])
        self.assertEqual(len(versions), 2)
        self.assertEqual(manifest['markerCount'], 2)
        self.assertEqual(json.loads(payload)['markerVersions'], versions)

    def test_marker_versions_are_returned_for_durable_checkpoint(self):
        manifest, _, versions = dirty.plan('p', 'a' * 64, T0, T1, [marker('one', ['entries/a'])], {},
            lambda paths, time: {paths[0]: None})
        self.assertEqual(manifest['deletedCount'], 1)
        self.assertEqual(versions, {P + 'backupDirty/one': T1})

    def test_malformed_markers_and_partial_reads_fail_closed(self):
        for docs in ([marker('one', ['backupDirty/one'])], [marker('one', ['entries/a']), marker('one', ['entries/b'])]):
            with self.assertRaises(ValueError):
                dirty.plan('p', 'a' * 64, T0, T1, docs, {}, lambda *_: {})
        with self.assertRaisesRegex(ValueError, 'Incomplete'):
            dirty.plan('p', 'a' * 64, T0, T1, [marker('one', ['entries/a'])], {}, lambda *_: {})

    def test_marker_versions_not_request_timestamps_control_change_detection(self):
        item = marker('one', ['entries/a'])
        item['fields']['committedAt']['timestampValue'] = '2026-11-30T23:59:59Z'
        older = {P + 'backupDirty/one': '2026-11-30T23:00:00Z'}
        manifest, _, _ = dirty.plan('p', 'a' * 64, T0, T1, [item], older,
            lambda paths, time: {paths[0]: None})
        self.assertEqual(manifest['deletedCount'], 1)
        with self.assertRaisesRegex(ValueError, 'missing'):
            dirty.plan('p', 'a' * 64, T0, T1, [], older, lambda *_: {})


if __name__ == '__main__':
    unittest.main()
