"""Google Drive backup transports.

Production uses ImmutableDriveStore: staged uploads, byte verification and
immutable hash-linked publication. The legacy mutable DriveStore checkpoint
methods remain for protocol tests only; production does not depend on ETags.
"""
import hashlib
import datetime as dt
import json
import urllib.parse
import urllib.request

API = 'https://www.googleapis.com/drive/v3/files/'
UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files/'


class DriveStore:
    def __init__(self, access_token, folder_id, checkpoint_id, transport=None):
        if not access_token or not folder_id or not checkpoint_id:
            raise ValueError('Token, folder and existing checkpoint are required')
        self.token, self.folder, self.checkpoint = access_token, folder_id, checkpoint_id
        self.transport = transport or self._request

    def _request(self, method, url, body=None, headers=None):
        headers = dict(headers or {}, Authorization='Bearer '+self.token)
        request = urllib.request.Request(url, data=body, headers=headers, method=method)
        with urllib.request.urlopen(request, timeout=120) as response:
            return response.read(), response.headers

    def read_head(self):
        data, headers = self.transport('GET', API+urllib.parse.quote(self.checkpoint, safe='')+'?alt=media')
        revision = headers.get('ETag') or headers.get('etag')
        if not revision:
            raise ValueError('Drive checkpoint has no ETag; conditional updates unavailable')
        value = json.loads(data)
        if not isinstance(value, dict):
            raise ValueError('Invalid Drive checkpoint')
        return value, revision

    def put_archive(self, digest, content, _property='ctIncremental', _stage=False):
        if hashlib.sha256(content).hexdigest() != digest:
            raise ValueError('Archive digest mismatch')
        boundary = 'ct-'+digest[:48]
        prefix = 'ct-firestore-baseline' if _property=='ctIncrementalBaseline' else 'ct-firestore-increment'
        stamp = dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H-%M-%SZ')
        metadata = json.dumps({'name': prefix+'-'+stamp+'-'+digest[:12]+'.zip', 'parents': [self.folder],
                              'appProperties': {_property: 'staging-v1' if _stage else 'v1', 'sha256': digest}}).encode()
        payload = (b'--'+boundary.encode()+b'\r\nContent-Type: application/json\r\n\r\n'+metadata+
                   b'\r\n--'+boundary.encode()+b'\r\nContent-Type: application/zip\r\n\r\n'+content+
                   b'\r\n--'+boundary.encode()+b'--\r\n')
        data, _ = self.transport('POST', UPLOAD+'?uploadType=multipart&fields=id,size,md5Checksum', payload,
                                {'Content-Type': 'multipart/related; boundary='+boundary})
        result = json.loads(data)
        if (not result.get('id') or int(result.get('size', -1)) != len(content)
                or result.get('md5Checksum') != hashlib.md5(content).hexdigest()):
            raise ValueError('Drive upload metadata failed verification')
        if _stage:
            if self.get_archive(result['id']) != content:
                raise ValueError('Staged archive readback failed; archive not published')
            self.transport('PATCH', API+urllib.parse.quote(result['id'], safe=''),
                json.dumps({'appProperties': {_property: 'v1', 'sha256': digest}}).encode(),
                {'Content-Type': 'application/json'})
        return result['id']

    def get_archive(self, identifier):
        data, _ = self.transport('GET', API+urllib.parse.quote(identifier, safe='')+'?alt=media')
        return data

    def compare_and_swap_head(self, revision, head):
        if not isinstance(revision, str) or not revision:
            raise ValueError('A checkpoint ETag is required')
        self.transport('PATCH', UPLOAD+urllib.parse.quote(self.checkpoint, safe='')+'?uploadType=media',
                       json.dumps(head, sort_keys=True, separators=(',', ':')).encode(),
                       {'Content-Type': 'application/json', 'If-Match': revision})


class ImmutableDriveStore(DriveStore):
    """Uses the same archive transport without a mutable checkpoint file."""
    def __init__(self, access_token, folder_id, transport=None):
        super().__init__(access_token, folder_id, 'unused-immutable-checkpoint', transport)
        self._cache = {}

    def put_archive(self, digest, content):
        return super().put_archive(digest, content, _stage=True)

    def put_baseline(self, digest, content):
        return super().put_archive(digest, content, _property='ctIncrementalBaseline', _stage=True)

    def inventory(self, property_name='ctIncremental'):
        if property_name not in ['ctIncremental', 'ctIncrementalBaseline']:
            raise ValueError('Unsupported archive class')
        escaped = self.folder.replace('\\', '\\\\').replace("'", "\\'")
        params = {'q': "'"+escaped+"' in parents and trashed = false and appProperties has { key='"+property_name+"' and value='v1' }",
                  'fields': 'nextPageToken,files(id,size,md5Checksum,version)', 'pageSize': 100}
        seen, result = set(), []
        while True:
            raw, _ = self.transport('GET', API.rstrip('/')+'?'+urllib.parse.urlencode(params))
            page = json.loads(raw)
            for item in page.get('files', []):
                ident = item['id']
                if ident in seen:
                    raise ValueError('Duplicate archive in Drive inventory')
                seen.add(ident)
                version = (item.get('version'), item.get('md5Checksum'), item.get('size'))
                cached = self._cache.get(ident)
                if cached and all(version) and cached[0] == version:
                    content = cached[1]
                else:
                    content = self.get_archive(ident)
                    if item.get('md5Checksum') and hashlib.md5(content).hexdigest() != item['md5Checksum']:
                        raise ValueError('Drive inventory archive checksum mismatch')
                    self._cache[ident] = (version, content)
                result.append((ident, content))
            next_page = page.get('nextPageToken')
            if not next_page:
                return result
            if next_page == params.get('pageToken'):
                raise ValueError('Drive inventory pagination did not advance')
            params['pageToken'] = next_page

    def cleanup_staging(self, now=None):
        """Remove only incomplete uploads older than seven days, never a chain."""
        now = now or dt.datetime.now(dt.timezone.utc)
        escaped = self.folder.replace('\\', '\\\\').replace("'", "\\'")
        removed = 0
        for property_name in ['ctIncremental', 'ctIncrementalBaseline']:
            params = {'q': "'"+escaped+"' in parents and trashed = false and appProperties has { key='"+property_name+"' and value='staging-v1' }",
                      'fields': 'nextPageToken,files(id,name,createdTime,appProperties)', 'pageSize': 100}
            seen = set()
            while True:
                raw, _ = self.transport('GET', API.rstrip('/')+'?'+urllib.parse.urlencode(params))
                page = json.loads(raw)
                for item in page.get('files', []):
                    properties = item.get('appProperties', {})
                    digest = properties.get('sha256', '')
                    if (properties.get(property_name) != 'staging-v1' or len(digest) != 64
                            or any(c not in '0123456789abcdef' for c in digest)
                            or not item.get('name', '').endswith(digest[:12]+'.zip')):
                        continue
                    created = dt.datetime.fromisoformat(item['createdTime'].replace('Z', '+00:00'))
                    if created.tzinfo is None or created >= now-dt.timedelta(days=7):
                        continue
                    # Workflow serialization prevents another automated writer
                    # promoting these files; recheck metadata before removal.
                    url = API+urllib.parse.quote(item['id'], safe='')
                    latest, _ = self.transport('GET', url+'?fields=appProperties')
                    if json.loads(latest).get('appProperties', {}).get(property_name) != 'staging-v1':
                        continue
                    self.transport('DELETE', url)
                    removed += 1
                token = page.get('nextPageToken')
                if not token:
                    break
                if token in seen:
                    raise ValueError('Drive cleanup pagination repeated')
                seen.add(token); params['pageToken'] = token
        return removed
