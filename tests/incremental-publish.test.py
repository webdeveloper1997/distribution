import importlib.util
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('publish', Path(__file__).parents[1] / 'scripts/incremental-publish.py')
pub = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pub)


class Store:
    def __init__(self, head):
        self.head, self.revision, self.objects = head, 0, {}
        self.corrupt = self.interrupt = self.race = False
    def read_head(self):
        return self.head, self.revision
    def put_archive(self, digest, content):
        if self.interrupt:
            raise OSError('upload interrupted')
        self.objects[digest] = content
        return digest
    def get_archive(self, identifier):
        if self.race:
            self.revision += 1
        return b'bad bytes' if self.corrupt else self.objects[identifier]
    def compare_and_swap_head(self, revision, head):
        if revision != self.revision:
            raise ValueError('concurrent checkpoint update')
        self.head, self.revision = head, self.revision + 1


class PublicationTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name) / 'increment.zip'
        self.head = {'project': 'p', 'sha256': 'a'*64,
                     'readTime': '2026-12-01T00:00:00Z', 'archiveId': 'baseline'}
        manifest, payload = pub.fmt.build_increment('p', 'a'*64, self.head['readTime'],
            '2026-12-02T00:00:00Z', [], [], {})
        pub.fmt.write_increment(self.path, manifest, payload)
        self.store = Store(self.head)
    def test_publish_links_verified_archive_and_checkpoint(self):
        head = pub.publish(self.path, self.store, self.head)
        self.assertEqual(head, self.store.head)
        self.assertEqual(head['previousArchiveId'], 'baseline')
        self.assertEqual(head['markerVersions'], {})
    def test_upload_interruption_retains_checkpoint(self):
        self.store.interrupt = True
        with self.assertRaises(OSError):
            pub.publish(self.path, self.store, self.head)
        self.assertEqual(self.store.head, self.head)
    def test_corrupt_remote_archive_retains_checkpoint(self):
        self.store.corrupt = True
        with self.assertRaises(ValueError):
            pub.publish(self.path, self.store, self.head)
        self.assertEqual(self.store.head, self.head)
    def test_concurrent_checkpoint_change_rejects_publication(self):
        self.store.race = True
        with self.assertRaises(ValueError):
            pub.publish(self.path, self.store, self.head)
        self.assertEqual(self.store.head, self.head)
    def test_stale_job_rejected_before_upload(self):
        self.store.head = dict(self.head, sha256='b'*64)
        with self.assertRaises(ValueError):
            pub.publish(self.path, self.store, self.head)
        self.assertEqual(self.store.objects, {})


if __name__ == '__main__':
    unittest.main()
