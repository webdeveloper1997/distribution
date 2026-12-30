"""Retention planning for immutable incremental chains; never deletes files.

A baseline and all increments reachable from a retained checkpoint are kept.
Unreferenced files are only candidates after a grace period. Actual deletion
requires separately verified inventory and checkpoints from Google Drive.
"""
import datetime as dt


def candidates(files, heads, now, grace_days=7):
    if not heads or grace_days < 7 or now.tzinfo is None:
        raise ValueError('Verified heads, timezone and at least seven days grace required')
    index = {}
    for item in files:
        ident = item['id']
        if ident in index:
            raise ValueError('Duplicate archive identifier')
        index[ident] = item
    retained = set()
    for head in heads:
        ident, visited = head['archiveId'], set()
        while ident is not None:
            if ident in visited or ident not in index:
                raise ValueError('Missing or cyclic backup chain; retain everything')
            visited.add(ident)
            item = index[ident]
            if item.get('backupClass') != 'incremental-v1':
                raise ValueError('Unexpected archive ownership')
            retained.add(ident)
            if item.get('kind') == 'baseline':
                if item.get('previousArchiveId') is not None:
                    raise ValueError('Baseline cannot have a parent')
                break
            if item.get('kind') != 'increment' or not item.get('previousArchiveId'):
                raise ValueError('Incomplete backup ancestry')
            ident = item['previousArchiveId']
    result = []
    for ident, item in index.items():
        if ident in retained or item.get('backupClass') != 'incremental-v1':
            continue
        created = dt.datetime.fromisoformat(item['createdTime'].replace('Z', '+00:00'))
        if created.tzinfo is None:
            raise ValueError('Archive timestamp lacks timezone')
        if created < now - dt.timedelta(days=grace_days):
            result.append(ident)
    return sorted(result)
