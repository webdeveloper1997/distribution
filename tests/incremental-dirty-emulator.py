"""Synthetic dirty-marker snapshot and checkpoint-race test for the local emulator."""
import importlib.util
import json
from pathlib import Path
import urllib.request

def load(name, filename):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).parents[1] / 'scripts' / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

reader = load('reader', 'incremental-reader.py')
dirty = load('dirty', 'incremental-dirty.py')
prefix = 'projects/demo-incremental/databases/(default)/documents/'
base = 'http://127.0.0.1:18086/v1/' + prefix.rstrip('/')


def post(path, body):
    request = urllib.request.Request(base + path, json.dumps(body).encode(), {'Content-Type': 'application/json'})
    with urllib.request.urlopen(request, timeout=40) as response:
        return json.load(response)


def update(name, value):
    return {'update': {'name': prefix + name, 'fields': {'amount': {'integerValue': str(value)}}}}


def marker(paths):
    return {'update': {'name': prefix + 'backupDirty/staff-day', 'fields': {
        'paths': {'arrayValue': {'values': [{'stringValue': p} for p in paths]}}}},
        'updateTransforms': [{'fieldPath': 'committedAt', 'setToServerValue': 'REQUEST_TIME'}]}


before = post(':commit', {'writes': [update('entries/a', 10), update('entries/b', 20)]})['commitTime']
snapshot = post(':commit', {'writes': [update('entries/a', 15), {'delete': prefix + 'entries/b'},
    update('entries/c', 30), marker(['entries/a', 'entries/b', 'entries/c'])]})['commitTime']
markers = reader.read_dirty_markers(post, before, snapshot)
assert len(markers) == 1
manifest, payload, versions = dirty.plan('demo-incremental', 'a' * 64, before, snapshot, markers, {},
    lambda paths, stamp: reader.read_changed_documents(post, 'demo-incremental', paths, stamp))
assert manifest['documentCount'] == 2
assert json.loads(payload)['deleted'] == [prefix + 'entries/b']

# A new write after the snapshot must be found by the next version comparison.
later = post(':commit', {'writes': [update('entries/d', 40), marker(['entries/a', 'entries/b', 'entries/c', 'entries/d'])]})['commitTime']
markers_later = reader.read_dirty_markers(post, snapshot, later)
manifest2, payload2, versions2 = dirty.plan('demo-incremental', 'b' * 64, snapshot, later, markers_later, versions,
    lambda paths, stamp: reader.read_changed_documents(post, 'demo-incremental', paths, stamp))
assert manifest2['documentCount'] == 3
assert prefix + 'entries/d' in [item['name'] for item in json.loads(payload2)['documents']]
assert versions2 != versions
print('The next snapshot detects and retains a concurrent change by marker version')
