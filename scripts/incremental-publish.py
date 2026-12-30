"""Experimental immutable archive publication; not wired to production.

The transport must provide content-addressed archive storage and an atomic
compare-and-swap head. No marker may be cleared before this returns successfully.
A transport without conditional head updates is not safe to use.
"""
import hashlib
import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location('incremental_format', Path(__file__).with_name('incremental-format.py'))
fmt = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fmt)


def publish(path, store, expected_head):
    """Verify remote bytes before atomically advancing the durable chain head.

    store.read_head() returns (head dict or None, opaque revision).
    store.put_archive(hash, bytes) returns an immutable object identifier.
    store.get_archive(identifier) returns bytes.
    store.compare_and_swap_head(revision, head) must reject a stale revision.
    Failed or conflicting publication can leave an unreferenced archive, never
    an advanced checkpoint. Archives must use a retention class distinct from
    the seven-day full-backup policy.
    """
    manifest, changes, digest = fmt.verify_increment(path)
    if not isinstance(expected_head, dict):
        raise ValueError('An initialized baseline checkpoint is required')
    if (manifest['previousHash'] != expected_head.get('sha256')
            or manifest['from'] != expected_head.get('readTime')
            or manifest['project'] != expected_head.get('project')):
        raise ValueError('Increment does not continue the expected checkpoint')
    if 'markerVersions' not in changes:
        raise ValueError('Increment has no durable marker checkpoint')
    current, revision = store.read_head()
    if current != expected_head:
        raise ValueError('Backup checkpoint changed; rebuild from the latest head')
    content = Path(path).read_bytes()
    if hashlib.sha256(content).hexdigest() != digest:
        raise ValueError('Archive changed after verification')
    identifier = store.put_archive(digest, content)
    remote = store.get_archive(identifier)
    if hashlib.sha256(remote).hexdigest() != digest or remote != content:
        raise ValueError('Remote archive verification failed; checkpoint retained')
    head = {'project': manifest['project'], 'sha256': digest,
            'readTime': manifest['readTime'], 'archiveId': identifier,
            'previousArchiveId': expected_head['archiveId'],
            'markerVersions': changes['markerVersions']}
    store.compare_and_swap_head(revision, head)
    persisted, _ = store.read_head()
    if persisted != head:
        raise ValueError('Checkpoint acknowledgement uncertain; retain all markers')
    return head
