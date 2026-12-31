"""Atomic capture for explicitly authorized privileged maintenance commits.

No credentials or network calls are performed here. Pass the existing commit
request function. Every privileged data change must include these marker writes;
Firestore IAM credentials bypass client Security Rules.
"""
import datetime as dt
import re
import uuid


def journaled_commit(project, body, request, actor='maintenance'):
    if not re.fullmatch(r'[a-z][a-z0-9-]{4,62}', project) or not re.fullmatch(r'[A-Za-z0-9_-]{1,128}', actor):
        raise ValueError('Invalid maintenance project or actor')
    writes = body.get('writes')
    if not isinstance(writes, list) or not writes or len(writes) > 498:
        raise ValueError('Use 1 to 498 business writes per journaled commit')
    prefix=f'projects/{project}/databases/(default)/documents/'
    paths=set()
    for write in writes:
        names=[write[key][field] for key,field in [('update','name'),('transform','document')] if key in write]
        if 'delete' in write: names.append(write['delete'])
        if len(names)!=1 or not isinstance(names[0],str) or not names[0].startswith(prefix):
            raise ValueError('Invalid maintenance mutation path')
        relative=names[0][len(prefix):]; parts=relative.split('/')
        if len(parts)%2 or not all(parts) or parts[0] in ['backupActive','backupDirty','backupJournal']:
            raise ValueError('Invalid or reserved maintenance mutation path')
        paths.add(names[0])
    shard=dt.datetime.now(dt.timezone.utc).strftime('%Y%m%d'); nonce=uuid.uuid4().hex[:20]
    marker={'update':{'name':prefix+'backupDirty/'+actor+'~'+shard,'fields':{
        'owner':{'stringValue':actor},'shard':{'stringValue':shard},'nonce':{'stringValue':nonce}}},
        'updateMask':{'fieldPaths':['owner','shard','nonce']},'updateTransforms':[
            {'fieldPath':'paths','appendMissingElements':{'values':[{'referenceValue':name} for name in sorted(paths)]}},
            {'fieldPath':'committedAt','setToServerValue':'REQUEST_TIME'}]}
    active={'update':{'name':prefix+'backupActive/'+actor,'fields':{
        'shard':{'stringValue':shard},'nonce':{'stringValue':nonce},
        'paths':{'arrayValue':{'values':[{'referenceValue':name} for name in sorted(paths)]}},
        'marker':{'referenceValue':prefix+'backupDirty/'+actor+'~'+shard}}},
        'updateTransforms':[{'fieldPath':'committedAt','setToServerValue':'REQUEST_TIME'}]}
    return request(':commit',{**body,'writes':[*writes,marker,active]})
