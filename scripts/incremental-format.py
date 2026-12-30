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


def build_increment(project, previous_hash, previous_time, read_time, documents, deleted):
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
    payload = canonical({'documents': items, 'deleted': tombstones})
    manifest = {'format': FORMAT, 'project': project, 'previousHash': previous_hash, 'from': previous_time,
                'readTime': read_time, 'documentCount': len(items), 'deletedCount': len(tombstones),
                'payloadSha256': hashlib.sha256(payload).hexdigest()}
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
                                       manifest['readTime'], changes['documents'], changes['deleted'])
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
    """Assemble one increment from an already verified and complete journal.

    read_paths must read at exactly read_time and return one result per path,
    with None representing an absent document at that snapshot. This function
    cannot prove the journal is complete. Cutover and security enforcement are
    required before it can be used for production backups.
    """
    lower, upper = stamp(previous_time), stamp(read_time)
    if upper <= lower:
        raise ValueError('Snapshot time must advance')
    changed = set()
    for event in events:
        if event.get('version') != 1:
            raise ValueError('Unsupported journal event version')
        when = stamp(event['committedAt'])
        if not lower < when <= upper:
            raise ValueError('Journal event outside checkpoint window')
        paths = event.get('paths')
        if not isinstance(paths, list) or not paths:
            raise ValueError('Journal event has no document paths')
        for path in paths:
            if not isinstance(path, str) or path.startswith('/') or path.startswith('backupJournal/'):
                raise ValueError('Invalid journal path')
            absolute = 'projects/' + project + '/databases/(default)/documents/' + path
            if not valid_path(absolute, project):
                raise ValueError('Invalid journal path')
            changed.add(absolute)
    requested = sorted(changed)
    found = read_paths(requested, read_time) if requested else {}
    if set(found) != set(requested):
        raise ValueError('Incomplete snapshot response')
    documents, deleted = [], []
    for path in requested:
        document = found[path]
        if document is None:
            deleted.append(path)
        elif document.get('name') == path:
            documents.append(document)
        else:
            raise ValueError('Mismatched snapshot document')
    return build_increment(project, previous_hash, previous_time, read_time, documents, deleted)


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


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Validate an existing baseline and incremental chain without writing Firestore.')
    parser.add_argument('baseline')
    parser.add_argument('increments', nargs='*')
    args = parser.parse_args()
    print(json.dumps(verify_chain(args.baseline, args.increments), indent=2))
