"""Synthetic end-to-end incremental restore test. Only touches local emulator."""
import importlib.util
import json
from pathlib import Path
import tempfile
import urllib.request

spec = importlib.util.spec_from_file_location('reader', Path(__file__).parents[1] / 'scripts/incremental-reader.py')
reader = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reader)
module = reader.incremental_format
dirty_spec = importlib.util.spec_from_file_location('dirty', Path(__file__).parents[1] / 'scripts/incremental-dirty.py')
dirty = importlib.util.module_from_spec(dirty_spec)
dirty_spec.loader.exec_module(dirty)
prefix = 'projects/demo-incremental/databases/(default)/documents/'
base = 'http://127.0.0.1:18086/v1/' + prefix.rstrip('/')


def post(path, body):
    request = urllib.request.Request(base + path, json.dumps(body).encode(), {'Content-Type': 'application/json'})
    with urllib.request.urlopen(request, timeout=40) as response:
        return json.load(response)


def update(name, value):
    return {'update': {'name': prefix + name, 'fields': {'amount': {'integerValue': str(value)}}}}


ref_write = {'update': {'name': prefix + 'entries/ref', 'fields': {
    'linked': {'referenceValue': prefix + 'retailers/example'}}}}
baseline_time = post(':commit', {'writes': [update('entries/a', 10), update('entries/b', 20), ref_write]})['commitTime']
baseline_paths = [prefix + 'entries/a', prefix + 'entries/b', prefix + 'entries/ref']
baseline = reader.read_changed_documents(post, 'demo-incremental', baseline_paths, baseline_time)
assert all(baseline.values())

journal = {'update': {'name': prefix + 'backupDirty/increment-test', 'fields': {
    'paths': {'arrayValue': {'values': [
        {'stringValue': 'entries/a'}, {'stringValue': 'entries/b'}, {'stringValue': 'entries/c'}]}}}},
    'updateTransforms': [{'fieldPath': 'committedAt', 'setToServerValue': 'REQUEST_TIME'}]}
next_time = post(':commit', {'writes': [update('entries/a', 15), {'delete': prefix + 'entries/b'},
                                        update('entries/c', 30), journal]})['commitTime']
markers = reader.read_dirty_markers(post, baseline_time, next_time)
assert len(markers) == 1
manifest, payload, _ = dirty.plan('demo-incremental', 'a' * 64, baseline_time, next_time,
                                  markers, {}, lambda paths, stamp: reader.read_changed_documents(post, 'demo-incremental', paths, stamp))
with tempfile.TemporaryDirectory() as directory:
    archive = Path(directory) / 'increment.zip'
    module.write_increment(archive, manifest, payload)
    restored, _, _ = module.apply_increment(baseline, 'a' * 64, baseline_time, archive)
assert restored[prefix + 'entries/a']['fields']['amount']['integerValue'] == '15'
assert prefix + 'entries/b' not in restored
assert restored[prefix + 'entries/c']['fields']['amount']['integerValue'] == '30'
target = 'http://127.0.0.1:18086/v1/projects/demo-restored/databases/(default)/documents'
writes = module.prepare_restore_writes(restored, 'demo-incremental', 'demo-restored')
request = urllib.request.Request(target + ':commit', json.dumps({'writes': writes}).encode(), {'Content-Type': 'application/json'})
with urllib.request.urlopen(request, timeout=40) as response:
    json.load(response)
with urllib.request.urlopen(target + '/entries/ref', timeout=40) as response:
    restored_ref = json.load(response)
assert restored_ref['fields']['linked']['referenceValue'] == 'projects/demo-restored/databases/(default)/documents/retailers/example'
print('Synthetic increment restored with create, update, delete and remapped internal references')
