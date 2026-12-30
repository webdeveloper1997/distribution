#!/usr/bin/env python3
"""Offline incremental-backup format and restore validation.

This module deliberately does not read or write production services. Change
capture and a verified cutover are required before the format can be used.
"""
import datetime
import hashlib
import json
import zipfile
import argparse

FORMAT = 'ct-firestore-incremental-v1'


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()


def stamp(value):
    parsed = datetime.datetime.fromisoformat(value.replace('Z', '+00:00'))
    if parsed.tzinfo is None:
        raise ValueError('Timestamp must have a timezone')
    return parsed.astimezone(datetime.timezone.utc)


def valid_path(name, project):
    prefix = 'projects/' + project + '/databases/(default)/documents/'
    if not isinstance(name, str) or not name.startswith(prefix):
        return False
    segments = name[len(prefix):].split('/')
    return bool(segments) and len(segments) % 2 == 0 and all(segments)


def decode_journal_document(document, project):
    name = document.get('name', '')
    if not valid_path(name, project) or name.split('/documents/', 1)[1].split('/')[0] != 'backupJournal':
        raise ValueError('Unexpected journal document')
    try:
        fields = document['fields']
        version = int(fields['version']['integerValue'])
        committed = fields['committedAt']['timestampValue']
        paths = [item['stringValue'] for item in fields['paths']['arrayValue']['values']]
        stamp(committed)
    except (KeyError, TypeError, ValueError) as error:
        raise ValueError('Invalid journal document') from error
    return {'version': version, 'committedAt': committed, 'paths': paths}


def normalize_batch_results(project, requested, responses, read_time):
    """Check a Firestore batchGet response before using it in a backup."""
    requested = set(requested)
    result = {}
    for response in responses:
        if stamp(response['readTime']) != stamp(read_time):
            raise ValueError('Snapshot response has the wrong read time')
        if 'found' in response and 'missing' not in response:
            document = response['found']
            name = document['name']
        elif 'missing' in response and 'found' not in response:
            name, document = response['missing'], None
        else:
            raise ValueError('Invalid snapshot response')
        if not valid_path(name, project) or name not in requested or name in result:
            raise ValueError('Unexpected or duplicate snapshot result')
        result[name] = document
    if set(result) != requested:
        raise ValueError('Incomplete snapshot response')
    return result


def build_increment(project, previous_hash, previous_time, read_time, documents, deleted, marker_versions=None):
    """Build a snapshot delta after a complete set of changed paths was found."""
    if len(previous_hash) != 64 or any(c not in '0123456789abcdef' for c in previous_hash):
        raise ValueError('Previous archive hash is invalid')
    if stamp(read_time) <= stamp(previous_time):
        raise ValueError('Snapshot time must advance')
    items = sorted(documents, key=lambda x: x['name'])
    tombstones = sorted(deleted)
    names = [d['name'] for d in items]
    if any(not valid_path(n, project) for n in names + tombstones):
        raise ValueError('Invalid document path')
    if len(set(names)) != len(names) or len(set(tombstones)) != len(tombstones) or set(names) & set(tombstones):
        raise ValueError('Duplicate or conflicting document paths')
    for document in items:
        if not isinstance(document.get('fields', {}), dict):
            raise ValueError('Invalid document fields')
        if stamp(document['updateTime']) > stamp(read_time):
            raise ValueError('Document is newer than snapshot')
    changes = {'documents': items, 'deleted': tombstones}
    if marker_versions is not None:
        prefix = 'projects/' + project + '/databases/(default)/documents/backupDirty/'
        if not isinstance(marker_versions, dict):
            raise ValueError('Invalid marker-version map')
        for name, version in marker_versions.items():
            if not valid_path(name, project) or not name.startswith(prefix) or len(name[len(prefix):].split('/')) != 1 or stamp(version) > stamp(read_time):
                raise ValueError('Invalid marker-version map')
        changes['markerVersions'] = marker_versions
    payload = canonical(changes)
    manifest = {'format': FORMAT, 'project': project, 'previousHash': previous_hash, 'from': previous_time,
                'readTime': read_time, 'documentCount': len(items), 'deletedCount': len(tombstones),
                'payloadSha256': hashlib.sha256(payload).hexdigest()}
    if marker_versions is not None:
        manifest['markerCount'] = len(marker_versions)
    return manifest, payload


def write_increment(path, manifest, payload):
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        archive.writestr('manifest.json', canonical(manifest))
        archive.writestr('changes.json', payload)
    return verify_increment(path)


def verify_increment(path):
    with open(path, 'rb') as source:
        archive_hash = hashlib.sha256(source.read()).hexdigest()
    with zipfile.ZipFile(path) as archive:
        if archive.testzip() is not None or set(archive.namelist()) != {'manifest.json', 'changes.json'}:
            raise ValueError('Invalid increment archive')
        manifest = json.loads(archive.read('manifest.json'))
        payload = archive.read('changes.json')
    if manifest.get('format') != FORMAT or hashlib.sha256(payload).hexdigest() != manifest.get('payloadSha256'):
        raise ValueError('Invalid increment checksum or format')
    changes = json.loads(payload)
    rebuilt, encoded = build_increment(manifest['project'], manifest['previousHash'], manifest['from'],
                                       manifest['readTime'], changes['documents'], changes['deleted'], changes.get('markerVersions'))
    if rebuilt != manifest or encoded != payload:
        raise ValueError('Increment manifest does not match payload')
    return manifest, changes, archive_hash


def apply_increment(state, chain_hash, chain_time, archive):
    manifest, changes, digest = verify_increment(archive)
    if manifest['previousHash'] != chain_hash or manifest['from'] != chain_time:
        raise ValueError('Missing, out-of-order, or wrong backup chain')
    result = dict(state)
    for name in changes['deleted']:
        result.pop(name, None)
    for document in changes['documents']:
        result[document['name']] = document
    return result, digest, manifest['readTime']


def build_from_journal(project, previous_hash, previous_time, read_time, events, read_paths):
    """Fail closed: request-time filtering cannot prove complete capture."""
    raise RuntimeError('Timestamp-only journal assembly is unsafe and disabled')


def read_baseline(path):
    with open(path, 'rb') as source:
        digest = hashlib.sha256(source.read()).hexdigest()
    with zipfile.ZipFile(path) as archive:
        if archive.testzip() is not None:
            raise ValueError('Corrupt baseline archive')
        manifest = json.loads(archive.read('manifest.json'))
        raw = archive.read('documents.jsonl')
    if manifest.get('format') != 'firestore-rest-documents-jsonl-v1':
        raise ValueError('Unsupported baseline format')
    if hashlib.sha256(raw).hexdigest() != manifest['sha256']:
        raise ValueError('Baseline checksum mismatch')
    documents = [json.loads(line) for line in raw.splitlines()]
    if len(documents) != manifest['documentCount']:
        raise ValueError('Baseline document count mismatch')
    state = {}
    for document in documents:
        name = document['name']
        if not valid_path(name, manifest['project']) or name in state:
            raise ValueError('Invalid or duplicate baseline path')
        if stamp(document['updateTime']) > stamp(manifest['readTime']):
            raise ValueError('Baseline document is newer than snapshot')
        state[name] = document
    return state, digest, manifest['readTime'], manifest['project']


def verify_chain(baseline, increments):
    state, digest, time, project = read_baseline(baseline)
    for archive in increments:
        manifest, _, _ = verify_increment(archive)
        if manifest['project'] != project:
            raise ValueError('Increment belongs to a different project')
        state, digest, time = apply_increment(state, digest, time, archive)
    return {'project': project, 'readTime': time, 'documentCount': len(state), 'lastHash': digest}


def verify_dirty_chain(baseline, increments):
    """Validate a chain and its immutable, non-decreasing marker checkpoints.

    This proves file integrity and ordering, not that every writer recorded a
    marker. A production cutover still requires capture and rules enforcement.
    """
    state, digest, time, project = read_baseline(baseline)
    prefix = 'projects/' + project + '/databases/(default)/documents/backupDirty/'
    versions = {name: item['updateTime'] for name, item in state.items()
                if name.startswith(prefix) and len(name[len(prefix):].split('/')) == 1}
    for archive in increments:
        manifest, changes, _ = verify_increment(archive)
        if manifest['project'] != project or 'markerVersions' not in changes:
            raise ValueError('Increment lacks a valid marker checkpoint')
        if any(d['name'].startswith(prefix) for d in changes['documents']) or any(n.startswith(prefix) for n in changes['deleted']):
            raise ValueError('Marker metadata cannot be applied as business data')
        next_versions = changes['markerVersions']
        if not set(versions).issubset(next_versions):
            raise ValueError('A previously observed marker is missing')
        if any(stamp(next_versions[name]) < stamp(version) for name, version in versions.items()):
            raise ValueError('Marker version moved backwards')
        state, digest, time = apply_increment(state, digest, time, archive)
        versions = next_versions
    return {'project': project, 'readTime': time, 'documentCount': len(state),
            'lastHash': digest, 'markerVersions': versions}


def prepare_restore_writes(state, source_project, target_project):
    """Prepare REST updates in memory without performing any database writes.

    Internal Firestore references must point at the restore target. References
    to other projects remain unchanged and require separate human review.
    """
    if not source_project or not target_project or '/' in source_project or '/' in target_project:
        raise ValueError('Invalid project identifier')
    source = 'projects/' + source_project + '/databases/(default)/documents/'
    target = 'projects/' + target_project + '/databases/(default)/documents/'

    def remap(value):
        if isinstance(value, list):
            return [remap(item) for item in value]
        if isinstance(value, dict):
            result = {key: remap(item) for key, item in value.items()}
            ref = result.get('referenceValue')
            if isinstance(ref, str) and ref.startswith(source):
                result['referenceValue'] = target + ref[len(source):]
            return result
        return value

    writes = []
    for name, document in sorted(state.items()):
        if name != document['name'] or not valid_path(name, source_project):
            raise ValueError('Invalid source document')
        writes.append({'update': {'name': target + name[len(source):], 'fields': remap(document.get('fields', {}))}})
    return writes


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Validate an existing baseline and incremental chain without writing Firestore.')
    parser.add_argument('baseline')
    parser.add_argument('increments', nargs='*')
    args = parser.parse_args()
    print(json.dumps(verify_chain(args.baseline, args.increments), indent=2))
