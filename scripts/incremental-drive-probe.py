"""Live conditional-update test against a disposable Drive checkpoint only."""
import importlib.util
import json
import os
import urllib.error
from pathlib import Path
from google.oauth2 import credentials

def load(name, filename):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(filename))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

backup = load('backup', 'drive-backup.py')
store_module = load('store', 'incremental-drive-store.py')

def main():
    drive = credentials.Credentials(None, refresh_token=os.environ['DRIVE_BACKUP_REFRESH_TOKEN'],
        token_uri='https://oauth2.googleapis.com/token', client_id=os.environ['DRIVE_BACKUP_CLIENT_ID'],
        client_secret=os.environ['DRIVE_BACKUP_CLIENT_SECRET'], scopes=['https://www.googleapis.com/auth/drive.file'])
    access = backup.token(drive)
    created = backup.request(backup.DRIVE+'/files?fields=id', access,
        {'name': 'ct-incremental-checkpoint-probe.json', 'parents': [os.environ['DRIVE_BACKUP_FOLDER_ID']],
         'appProperties': {'ctIncrementalProbe': 'v1'}}, method='POST')
    store = store_module.DriveStore(access, os.environ['DRIVE_BACKUP_FOLDER_ID'], created['id'])
    try:
        store._request('PATCH', store_module.UPLOAD+created['id']+'?uploadType=media', b'{"probe":0}',
                       {'Content-Type': 'application/json'})
        head, revision = store.read_head()
        assert head == {'probe': 0}
        store.compare_and_swap_head(revision, {'probe': 1})
        updated, new_revision = store.read_head()
        assert updated == {'probe': 1} and new_revision != revision
        try:
            store.compare_and_swap_head(revision, {'probe': 2})
        except urllib.error.HTTPError as error:
            if error.code != 412:
                raise
        else:
            raise RuntimeError('Drive accepted a stale ETag: conditional checkpoint is unsafe')
        assert store.read_head()[0] == {'probe': 1}
        print('PASS: Drive ETag conditional update rejects stale writers.')
    finally:
        store._request('DELETE', store_module.API+created['id'])
        print('Disposable probe checkpoint removed. Existing backups untouched.')

if __name__ == '__main__':
    main()
