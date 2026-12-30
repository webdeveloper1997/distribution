"""Drive transport for the experimental incremental publication protocol.

Uses an existing checkpoint file ID. Baseline initialization is separate.
Requires Google Drive to supply ETags and honor If-Match updates; fails closed
without them. No scheduled job imports this module until live validation.
"""
import hashlib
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

    def put_archive(self, digest, content):
        if hashlib.sha256(content).hexdigest() != digest:
            raise ValueError('Archive digest mismatch')
        boundary = 'ct-increment-'+digest
        metadata = json.dumps({'name': digest+'.zip', 'parents': [self.folder],
                              'appProperties': {'ctIncremental': 'v1', 'sha256': digest}}).encode()
        payload = (b'--'+boundary.encode()+b'\r\nContent-Type: application/json\r\n\r\n'+metadata+
                   b'\r\n--'+boundary.encode()+b'\r\nContent-Type: application/zip\r\n\r\n'+content+
                   b'\r\n--'+boundary.encode()+b'--\r\n')
        data, _ = self.transport('POST', UPLOAD+'?uploadType=multipart&fields=id,size,md5Checksum', payload,
                                {'Content-Type': 'multipart/related; boundary='+boundary})
        result = json.loads(data)
        if (not result.get('id') or int(result.get('size', -1)) != len(content)
                or result.get('md5Checksum') != hashlib.md5(content).hexdigest()):
            raise ValueError('Drive upload metadata failed verification')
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

    def inventory(self):
        escaped = self.folder.replace('\\', '\\\\').replace("'", "\\'")
        params = {'q': "'"+escaped+"' in parents and trashed = false and appProperties has { key='ctIncremental' and value='v1' }",
                  'fields': 'nextPageToken,files(id)', 'pageSize': 100}
        seen, result = set(), []
        while True:
            raw, _ = self.transport('GET', API.rstrip('/')+'?'+urllib.parse.urlencode(params))
            page = json.loads(raw)
            for item in page.get('files', []):
                ident = item['id']
                if ident in seen:
                    raise ValueError('Duplicate archive in Drive inventory')
                seen.add(ident)
                result.append((ident, self.get_archive(ident)))
            next_page = page.get('nextPageToken')
            if not next_page:
                return result
            if next_page == params.get('pageToken'):
                raise ValueError('Drive inventory pagination did not advance')
            params['pageToken'] = next_page
