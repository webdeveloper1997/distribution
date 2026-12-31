#!/usr/bin/env python3
"""Create a point-in-time Firestore backup and upload it to Google Drive.

The test workspace is the only nested document hierarchy in the app schema.
This program refuses to silently skip a page or a failed collection read.
"""
import concurrent.futures
import datetime as dt
import hashlib
import json
import os
import tempfile
import urllib.parse
import urllib.request
import zipfile

PROJECT = 'credit-recovery-88d3b'
ROOT = f'https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents'
DRIVE = 'https://www.googleapis.com/drive/v3'


def request(url, token, body=None, method=None, headers=None):
    payload = None if body is None else json.dumps(body).encode()
    h = {'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'}
    h.update(headers or {})
    with urllib.request.urlopen(urllib.request.Request(url, data=payload, headers=h, method=method), timeout=90) as response:
        return json.load(response)


def token(credential):
    import google.auth.transport.requests
    credential.refresh(google.auth.transport.requests.Request())
    return credential.token


def list_collections(path, access, read_time=None):
    result, page = [], None
    while True:
        body = {'pageSize': 300}
        if read_time:
            body['readTime'] = read_time
        if page:
            body['pageToken'] = page
        response = request(ROOT + path + ':listCollectionIds', access, body)
        result.extend(response.get('collectionIds', []))
        page = response.get('nextPageToken')
        if not page:
            return sorted(result)


def read_collection(path, name, access, read_time):
    body = {'structuredQuery': {'from': [{'collectionId': name}]}, 'readTime': read_time}
    result = request(ROOT + path + ':runQuery', access, body)
    return [row['document'] for row in result if 'document' in row]


def missing_documents(path, access, read_time=None):
    result, page = [], None
    while True:
        params = {'showMissing': 'true', 'pageSize': 300}
        if read_time:
            params['readTime'] = read_time
        if page:
            params['pageToken'] = page
        response = request(ROOT + path + '?' + urllib.parse.urlencode(params), access)
        result.extend(response.get('documents', []))
        page = response.get('nextPageToken')
        if not page:
            return result



def missing_runs(owner, access, read_time=None):
    path = '/testWorkspaces/' + urllib.parse.quote(owner, safe='') + '/runs'
    return missing_documents(path, access, read_time)


def missing_owners(access, read_time=None):
    return missing_documents('/testWorkspaces', access, read_time)


def backup(access, output, read_time=None):
    read_time = read_time or (dt.datetime.now(dt.timezone.utc) - dt.timedelta(seconds=15)).isoformat().replace('+00:00', 'Z')

    def discover():
        jobs = [('', name) for name in list_collections('', access, read_time)]
        owners = missing_owners(access, read_time) if any(name=='testWorkspaces' for _,name in jobs) else []
        for owner in owners:
            owner_id = owner['name'].rsplit('/', 1)[-1]
            parent = '/testWorkspaces/' + urllib.parse.quote(owner_id, safe='')
            jobs.append((parent, 'runs'))
            for run in missing_runs(owner_id, access, read_time):
                path = '/' + run['name'].split('/documents/', 1)[1]
                jobs.extend((path, name) for name in list_collections(path, access, read_time))
        return sorted(jobs)

    jobs = discover()
    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
        results = list(pool.map(lambda job: read_collection(*job, access, read_time), jobs))
    if discover() != jobs:
        raise RuntimeError('Collection layout changed during backup. Retry.')
    documents = sorted((d for group in results for d in group), key=lambda d: d['name'])
    if not documents or len({d['name'] for d in documents}) != len(documents):
        raise RuntimeError('Empty backup or duplicate document paths.')
    payload = ('\n'.join(json.dumps(d, ensure_ascii=False, separators=(',', ':')) for d in documents) + '\n').encode()
    manifest = {'format': 'firestore-rest-documents-jsonl-v1', 'project': PROJECT, 'readTime': read_time,
                'documentCount': len(documents), 'collectionCount': len(jobs), 'sha256': hashlib.sha256(payload).hexdigest(),
                'scope': 'root collections and app test workspace runs',
                'excludes': ['Firebase Authentication', 'rules', 'indexes', 'external files']}
    with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        archive.writestr('manifest.json', json.dumps(manifest, indent=2))
        archive.writestr('documents.jsonl', payload)
    verify(output)
    return manifest


def verify(path):
    with zipfile.ZipFile(path) as archive:
        if archive.testzip():
            raise RuntimeError('Corrupt backup archive.')
        manifest = json.loads(archive.read('manifest.json'))
        payload = archive.read('documents.jsonl')
    if hashlib.sha256(payload).hexdigest() != manifest['sha256']:
        raise RuntimeError('Backup checksum mismatch.')
    docs = [json.loads(line) for line in payload.splitlines()]
    if len(docs) != manifest['documentCount'] or len({d['name'] for d in docs}) != len(docs):
        raise RuntimeError('Backup document count mismatch.')
    return manifest


def upload(path, name, folder, access):
    boundary = 'ct-backup-boundary'
    metadata = json.dumps({'name': name, 'parents': [folder], 'appProperties': {'ctBackup': 'firestore-v1'}}).encode()
    data = open(path, 'rb').read()
    payload = (b'--' + boundary.encode() + b'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + metadata +
               b'\r\n--' + boundary.encode() + b'\r\nContent-Type: application/zip\r\n\r\n' + data +
               b'\r\n--' + boundary.encode() + b'--\r\n')
    h = {'Authorization': 'Bearer ' + access, 'Content-Type': 'multipart/related; boundary=' + boundary}
    req = urllib.request.Request('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,md5Checksum', data=payload, headers=h)
    with urllib.request.urlopen(req, timeout=120) as response:
        result = json.load(response)
    if int(result.get('size', -1)) != len(data) or result.get('md5Checksum') != hashlib.md5(data).hexdigest():
        raise RuntimeError('Drive upload verification failed; retain all older backups.')
    return result


def retention_candidates(files, now):
    """Return only our old backups while retaining at least seven newest."""
    eligible = []
    for item in files:
        if item.get('appProperties', {}).get('ctBackup') != 'firestore-v1' or item.get('trashed'):
            continue
        try:
            created = dt.datetime.fromisoformat(item['createdTime'].replace('Z', '+00:00'))
        except (KeyError, ValueError):
            continue
        eligible.append((created, item['id']))
    eligible.sort(reverse=True)
    return [ident for created, ident in eligible[7:] if created < now - dt.timedelta(days=7)]


def cleanup(folder, access):
    files, page = [], None
    while True:
        # Folder IDs are obtained from configuration, never interpolated unescaped.
        escaped = folder.replace('\\', '\\\\').replace("'", "\\'")
        params = {'q': "'" + escaped + "' in parents and trashed = false", 'pageSize': 100,
                  'fields': 'nextPageToken,files(id,createdTime,trashed,appProperties)'}
        if page:
            params['pageToken'] = page
        response = request(DRIVE + '/files?' + urllib.parse.urlencode(params), access)
        files.extend(response.get('files', []))
        page = response.get('nextPageToken')
        if not page:
            break
    for ident in retention_candidates(files, dt.datetime.now(dt.timezone.utc)):
        url = DRIVE + '/files/' + urllib.parse.quote(ident, safe='')
        req = urllib.request.Request(url, headers={'Authorization': 'Bearer ' + access}, method='DELETE')
        with urllib.request.urlopen(req, timeout=60):
            pass


def main():
    from google.oauth2 import credentials, service_account
    sa = service_account.Credentials.from_service_account_info(json.loads(os.environ['FIRESTORE_BACKUP_SERVICE_ACCOUNT']), scopes=['https://www.googleapis.com/auth/datastore'])
    drive = credentials.Credentials(None, refresh_token=os.environ['DRIVE_BACKUP_REFRESH_TOKEN'], token_uri='https://oauth2.googleapis.com/token', client_id=os.environ['DRIVE_BACKUP_CLIENT_ID'], client_secret=os.environ['DRIVE_BACKUP_CLIENT_SECRET'], scopes=['https://www.googleapis.com/auth/drive.file'])
    with tempfile.TemporaryDirectory() as directory:
        path = os.path.join(directory, 'backup.zip')
        manifest = backup(token(sa), path)
        name = 'ct-firestore-' + manifest['readTime'].replace(':', '-').replace('.', '-') + '.zip'
        result = upload(path, name, os.environ['DRIVE_BACKUP_FOLDER_ID'], token(drive))
        print('Uploaded verified backup', result['name'], 'documents', manifest['documentCount'], 'bytes', result['size'])
        if os.environ.get('BACKUP_RETENTION_ENABLED') == 'true':
            cleanup(os.environ['DRIVE_BACKUP_FOLDER_ID'], token(drive))
        else:
            print('Automatic cleanup is disabled until restore testing succeeds.')


if __name__ == '__main__':
    main()
