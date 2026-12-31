#!/usr/bin/env python3
"""One initial Firestore snapshot, then changed-path backups to Drive.

Requires the capture-enabled application AND matching enforced rules deployed.
Run only under the workflow's shared firestore-drive-backup concurrency lock.
"""
import argparse
import hashlib
import importlib.util
import json
import os
import re
from pathlib import Path
import tempfile


def load(name, file):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(file))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


backup = load('full_backup', 'drive-backup.py')
reader = load('increment_reader', 'incremental-reader.py')
dirty = load('dirty_planner', 'incremental-dirty.py')
chain = load('immutable_chain', 'incremental-immutable.py')
drive_store = load('immutable_store', 'incremental-drive-store.py')
fmt = dirty.fmt


def server_read_time(request):
    path = f'projects/{backup.PROJECT}/databases/(default)/documents/backupControl/clock-read-time'
    response = request(':batchGet', {'documents': [path]})
    if len(response) != 1 or not response[0].get('readTime'):
        raise ValueError('No consistent server snapshot time')
    fmt.stamp(response[0]['readTime'])
    # Historical reads require microsecond precision; round down, never ahead.
    return re.sub(r'(\.\d{6})\d+(?=Z|[+-])', r'\1', response[0]['readTime'])


def business_fields(state):
    prefix = f'projects/{backup.PROJECT}/databases/(default)/documents/'
    return {name: item.get('fields', {}) for name, item in state.items()
            if name.startswith(prefix) and name[len(prefix):].split('/')[0] not in ['backupDirty', 'backupActive']}


def verify_source(baseline, store, head, access, directory):
    """One-time full comparison; never called by scheduled increment runs."""
    objects = store.inventory()
    verified = chain.recover(baseline, objects)
    if verified != head:
        raise ValueError('Backup chain changed during source verification')
    content = {hashlib.sha256(data).hexdigest(): data for _, data in objects}
    state, digest, time, _ = fmt.read_baseline(baseline)
    for index, ident in enumerate(head['increments']):
        path = directory / f'verify-{index}.zip'
        path.write_bytes(content[ident])
        state, digest, time = fmt.apply_increment(state, digest, time, path)
    source = directory / 'source-verification.zip'
    backup.backup(access, source, read_time=head['readTime'])
    expected, _, _, _ = fmt.read_baseline(source)
    if business_fields(state) != business_fields(expected):
        raise ValueError('Restored business state differs from the source snapshot')
    print('Verified restored business fields against source snapshot:', len(business_fields(state)), 'documents')


def run(store, request, access, directory, initialize=False, check_source=False):
    baselines = store.inventory('ctIncrementalBaseline')
    baseline_path = directory / 'baseline.zip'
    if not baselines:
        if not initialize:
            raise ValueError('No verified baseline. Initialization must be explicitly requested after capture deployment.')
        if store.inventory():
            raise ValueError('Increments exist without a baseline; refusing to create a disconnected chain')
        point = server_read_time(request)
        manifest = backup.backup(access, baseline_path, read_time=point)
        fmt.read_baseline(baseline_path)
        content = baseline_path.read_bytes()
        digest = hashlib.sha256(content).hexdigest()
        identifier = store.put_baseline(digest, content)
        if store.get_archive(identifier) != content:
            raise ValueError('Baseline readback verification failed')
        print('Initial baseline uploaded and verified:', manifest['documentCount'], 'documents')
    else:
        unique = {hashlib.sha256(content).hexdigest(): content for _, content in baselines}
        if len(unique) != 1:
            raise ValueError('Multiple distinct baselines found; refusing ambiguous recovery')
        baseline_path.write_bytes(next(iter(unique.values())))
    _, _, _, project = fmt.read_baseline(baseline_path)
    if project != backup.PROJECT:
        raise ValueError('Baseline belongs to a different Firebase project')
    head = chain.recover(baseline_path, store.inventory())
    if initialize:
        return head
    point = server_read_time(request)
    markers = reader.read_dirty_markers(request, head['readTime'], point)
    reads = 0
    def read_paths(paths, read_time):
        nonlocal reads
        reads += len(paths)
        return reader.read_changed_documents(request, backup.PROJECT, paths, read_time)
    manifest, payload, _ = dirty.plan(backup.PROJECT, head['sha256'], head['readTime'], point,
                                     markers, head['markerVersions'], read_paths)
    increment = directory / 'increment.zip'
    fmt.write_increment(increment, manifest, payload)
    head = chain.publish(increment, baseline_path, store, head)
    print('Increment uploaded and recovered:', manifest['documentCount'], 'documents,', manifest['deletedCount'],
          'deletions;', len(markers), 'marker documents;', reads, 'changed-path reads; no full Firestore scan')
    print('Estimated incremental document reads:',max(1,len(markers))+reads+1,'(excludes app traffic and one-time verification)')
    if check_source:
        verify_source(baseline_path, store, head, access, directory)
    return head


def preflight(store, request, access):
    """Read-only namespace and Drive compatibility check before deployment."""
    point=server_read_time(request)
    owners=backup.missing_owners(access,point)
    groups={}
    for table in ['backupDirty','backupActive']:
        response=request(':runQuery',{'structuredQuery':{'from':[{'collectionId':table}]},'readTime':point})
        groups[table]=[row['document'] for row in response if 'document' in row]
    prefix=f'projects/{backup.PROJECT}/databases/(default)/documents/'
    markers={}
    for item in groups['backupDirty']:
        fields=item.get('fields',{})
        try:
            owner=fields['owner']['stringValue'];shard=fields['shard']['stringValue']
            nonce=fields['nonce']['stringValue'];paths=fields['paths']['arrayValue']['values']
            fmt.stamp(fields['committedAt']['timestampValue'])
            valid=(set(fields)=={'owner','shard','nonce','paths','committedAt'}
                   and item['name']==prefix+'backupDirty/'+owner+'~'+shard
                   and re.fullmatch(r'[0-9]{8}',shard) and re.fullmatch(r'[a-zA-Z0-9]{20}',nonce)
                   and bool(paths) and all(fmt.valid_path(value['referenceValue'],backup.PROJECT) for value in paths))
        except (KeyError,TypeError,ValueError):
            valid=False
        if not valid: raise ValueError('Existing dirty-marker namespace needs an explicit migration')
        markers[item['name']]=fields
    for item in groups['backupActive']:
        fields=item.get('fields',{})
        try:
            uid=item['name'].split('/')[-1];shard=fields['shard']['stringValue'];nonce=fields['nonce']['stringValue']
            marker=markers[prefix+'backupDirty/'+uid+'~'+shard]
            valid=fields['marker']['referenceValue']==prefix+'backupDirty/'+uid+'~'+shard and marker['nonce']['stringValue']==nonce and set(fields).issubset({'shard','nonce','marker','paths','committedAt','testRun'})
            valid=valid and bool(fields['paths']['arrayValue']['values']) and all(value in marker['paths']['arrayValue']['values'] for value in fields['paths']['arrayValue']['values'])
            fmt.stamp(fields['committedAt']['timestampValue'])
        except (KeyError,TypeError,ValueError): valid=False
        if not valid: raise ValueError('Existing active-marker namespace needs an explicit migration')
    baselines=store.inventory('ctIncrementalBaseline');increments=store.inventory()
    if (baselines or increments) and os.environ.get('CAPTURE_DEPLOYMENT_VERIFIED')!='true':
        raise ValueError('Existing incremental archives require review before a new capture cutover')
    print('Read-only preflight passed:',len(groups['backupDirty']),'dirty markers,',len(groups['backupActive']),
          'active markers,',len(owners),'snapshot-listed workspace owners,',len(baselines),'baselines,',len(increments),'increments')


def main():
    parser = argparse.ArgumentParser()
    root_parser=parser
    parser=parser.add_mutually_exclusive_group()
    parser.add_argument('--preflight',action='store_true')
    parser.add_argument('--initialize', action='store_true')
    parser.add_argument('--verify-source', action='store_true', help='One-time full source comparison, never scheduled')
    args = root_parser.parse_args()
    if not args.preflight and os.environ.get('CAPTURE_DEPLOYMENT_VERIFIED') != 'true':
        raise ValueError('Capture deployment must be verified before running incremental backups')
    from google.oauth2 import credentials, service_account
    sa = service_account.Credentials.from_service_account_info(json.loads(os.environ['FIRESTORE_BACKUP_SERVICE_ACCOUNT']),
        scopes=['https://www.googleapis.com/auth/datastore'])
    drive = credentials.Credentials(None, refresh_token=os.environ['DRIVE_BACKUP_REFRESH_TOKEN'],
        token_uri='https://oauth2.googleapis.com/token', client_id=os.environ['DRIVE_BACKUP_CLIENT_ID'],
        client_secret=os.environ['DRIVE_BACKUP_CLIENT_SECRET'], scopes=['https://www.googleapis.com/auth/drive.file'])
    access = backup.token(sa)
    store = drive_store.ImmutableDriveStore(backup.token(drive), os.environ['DRIVE_BACKUP_FOLDER_ID'])
    def request(suffix, body):
        return backup.request(backup.ROOT+suffix, access, body)
    if args.preflight:
        preflight(store,request,access)
        return
    with tempfile.TemporaryDirectory() as directory:
        run(store, request, access, Path(directory), args.initialize, args.verify_source)
        print('Old incomplete uploads removed:', store.cleanup_staging())


if __name__ == '__main__':
    main()
