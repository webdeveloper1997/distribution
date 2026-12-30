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
prefix = 'projects/demo-incremental/databases/(default)/documents/'
base = 'http://127.0.0.1:18086/v1/' + prefix.rstrip('/')


def post(path, body):
    request = urllib.request.Request(base + path, json.dumps(body).encode(), {'Content-Type': 'application/json'})
    with urllib.request.urlopen(request, timeout=40) as response:
        return json.load(response)


def update(name, value):
    return {'update': {'name': prefix + name, 'fields': {'amount': {'integerValue': str(value)}}}}


baseline_time = post(':commit', {'writes': [update('entries/a', 10), update('entries/b', 20)]})['commitTime']
baseline_paths = [prefix + 'entries/a', prefix + 'entries/b']
baseline = reader.read_changed_documents(post, 'demo-incremental', baseline_paths, baseline_time)
assert all(baseline.values())

journal = {'update': {'name': prefix + 'backupJournal/increment-test', 'fields': {
    'version': {'integerValue': '1'}, 'paths': {'arrayValue': {'values': [
        {'stringValue': 'entries/a'}, {'stringValue': 'entries/b'}, {'stringValue': 'entries/c'}]}}}},
    'updateTransforms': [{'fieldPath': 'committedAt', 'setToServerValue': 'REQUEST_TIME'}]}
next_time = post(':commit', {'writes': [update('entries/a', 15), {'delete': prefix + 'entries/b'},
                                        update('entries/c', 30), journal]})['commitTime']
events = reader.read_journal(post, 'demo-incremental', baseline_time, next_time)
assert len(events) == 1
manifest, payload = module.build_from_journal('demo-incremental', 'a' * 64, baseline_time, next_time,
                                              events, lambda paths, stamp: reader.read_changed_documents(post, 'demo-incremental', paths, stamp))
with tempfile.TemporaryDirectory() as directory:
    archive = Path(directory) / 'increment.zip'
    module.write_increment(archive, manifest, payload)
    restored, _, _ = module.apply_increment(baseline, 'a' * 64, baseline_time, archive)
assert restored[prefix + 'entries/a']['fields']['amount']['integerValue'] == '15'
assert prefix + 'entries/b' not in restored
assert restored[prefix + 'entries/c']['fields']['amount']['integerValue'] == '30'
print('Synthetic snapshot and increment restored, including create, update and delete')
