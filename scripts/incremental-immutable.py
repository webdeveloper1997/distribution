"""Immutable incremental chain selection and publication.

The caller must serialize writers using the workflow's shared concurrency group.
All archives are downloaded and validated on recovery. There is no mutable head
file and no dependency on Drive ETags. This module does not read Firestore.
"""
import hashlib
import importlib.util
from pathlib import Path
import tempfile

spec = importlib.util.spec_from_file_location('fmt', Path(__file__).with_name('incremental-format.py'))
fmt = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fmt)


def recover(baseline, objects):
    """Verify all published increments and return the unique complete chain.

    objects is an iterable of (Drive id, archive bytes). Duplicate identical
    uploads are harmless. A fork, orphan or corrupt object stops recovery.
    """
    state, root, time, project = fmt.read_baseline(baseline)
    by_hash, children, ids = {}, {}, set()
    with tempfile.TemporaryDirectory() as directory:
        for ident, content in objects:
            if not isinstance(ident, str) or not ident or ident in ids:
                raise ValueError('Duplicate or invalid Drive identifier')
            ids.add(ident)
            digest = hashlib.sha256(content).hexdigest()
            path = Path(directory) / (digest+'.zip')
            path.write_bytes(content)
            manifest, changes, verified_hash = fmt.verify_increment(path)
            if verified_hash != digest or manifest['project'] != project or 'markerVersions' not in changes:
                raise ValueError('Invalid incremental archive')
            if digest in by_hash:
                continue
            by_hash[digest] = (path, manifest, changes)
            children.setdefault(manifest['previousHash'], set()).add(digest)
        current, chain, versions = root, [], fmt.verify_dirty_chain(baseline, [])['markerVersions']
        while current in children:
            if len(children[current]) != 1:
                raise ValueError('Backup chain fork detected; no checkpoint may advance')
            child = next(iter(children[current]))
            if child in chain:
                raise ValueError('Backup chain cycle')
            path, manifest, changes = by_hash[child]
            # Reuses full checksum, timestamp and marker monotonicity validation.
            chain.append(child)
            current = child
        if len(chain) != len(by_hash):
            raise ValueError('Missing parent or disconnected backup chain')
        verified = fmt.verify_dirty_chain(baseline, [by_hash[h][0] for h in chain])
        current, time, versions = verified['lastHash'], verified['readTime'], verified['markerVersions']
        return {'project': project, 'sha256': current, 'readTime': time,
                'markerVersions': versions, 'increments': chain}


def publish(path, baseline, store, expected):
    """Upload an increment and recover the chain before acknowledging success.

    A crash after upload is recovered by the next inventory scan. Never delete
    markers or dependent archives based only on an HTTP upload response.
    """
    before = recover(baseline, store.inventory())
    if before != expected:
        raise ValueError('Chain changed; rebuild increment from recovered head')
    manifest, changes, digest = fmt.verify_increment(path)
    if (manifest['project'] != before['project'] or manifest['previousHash'] != before['sha256']
            or manifest['from'] != before['readTime'] or 'markerVersions' not in changes):
        raise ValueError('Increment does not continue recovered chain')
    content = Path(path).read_bytes()
    if hashlib.sha256(content).hexdigest() != digest:
        raise ValueError('Archive changed during publication')
    identifier = store.put_archive(digest, content)
    if store.get_archive(identifier) != content:
        raise ValueError('Remote archive verification failed')
    after = recover(baseline, store.inventory())
    if after['sha256'] != digest:
        raise ValueError('Publication acknowledgement uncertain; retain all markers')
    return after
