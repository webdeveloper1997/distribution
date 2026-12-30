"""Live immutable-archive test inside a disposable Drive folder only."""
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
        {'name': 'ct-incremental-immutable-probe', 'mimeType': 'application/vnd.google-apps.folder',
         'parents': [os.environ['DRIVE_BACKUP_FOLDER_ID']],
         'appProperties': {'ctIncrementalProbe': 'v1'}}, method='POST')
    store = store_module.ImmutableDriveStore(access, created['id'])
    try:
        import hashlib
        content = b'ct-disposable-incremental-transport-probe'
        digest = hashlib.sha256(content).hexdigest()
        ident = store.put_archive(digest, content)
        assert store.get_archive(ident) == content
        assert store.inventory() == [(ident, content)]
        print('PASS: immutable upload, download and isolated inventory verified against live Drive.')
    finally:
        # Deleting this freshly created probe folder also removes its contents.
        store._request('DELETE', store_module.API+created['id'])
        print('Disposable probe folder removed. Existing backups untouched.')

if __name__ == '__main__':
    main()
