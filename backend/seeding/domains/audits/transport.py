"""Fresh OAG bodies with official origins checked before redirected connections."""
import time

import httpx

from ...native_report_authority import DOMAINS, official_url

LISTING_MAX_SECONDS = 45.0
LISTING_MAX_BYTES = 4 * 1024 * 1024
PDF_MAX_BYTES = 64 * 1024 * 1024
OFFICIAL_HOSTS = frozenset(DOMAINS['audits'][1])


def get_official_body(client, url, *, max_seconds=LISTING_MAX_SECONDS,
                      max_bytes=LISTING_MAX_BYTES):
    """Use the shared cumulative byte/attempt/deadline and per-hop origin gate.

    Discovery links are publisher input, not permission to contact another host.
    Content, edition, retention and publication checks remain with their owners.
    """
    if not official_url(url, 'audits'):
        raise ValueError('Official OAG HTTPS origin required')
    return client.get(url, raise_for_status=True, cache=False,
        max_seconds=max_seconds, max_bytes=max_bytes, allowed_hosts=OFFICIAL_HOSTS)


class OfficialSiteClient:
    """GET and HEAD for the new site, safe to call from a few threads at once.

    The shared client's bounded GET needs the main thread, and its limiter is
    one queue for every publisher. This keeps the same gate (Auditor-General's
    HTTPS hosts only, checked before every connection, redirects included) with
    its own limit: four at once, set by the caller, and a pause before a retry.
    """
    ATTEMPTS = 3
    PAUSE_SECONDS = 1.0
    TIMEOUT_SECONDS = 30.0

    def __init__(self, client):
        self._client = client

    def get(self, url):
        return self._request('GET', url)

    def head(self, url):
        return self._request('HEAD', url)

    def _request(self, method, url):
        for attempt in range(self.ATTEMPTS):
            try:
                return self._follow(method, url)
            except (httpx.TransportError, httpx.HTTPStatusError) as exc:
                status = exc.response.status_code if isinstance(exc, httpx.HTTPStatusError) else 503
                if attempt + 1 == self.ATTEMPTS or status < 500 and status != 429:
                    raise
                time.sleep(self.PAUSE_SECONDS * 2 ** attempt)
        raise RuntimeError('No request attempted')

    def _follow(self, method, url):
        target = httpx.URL(url)
        for _ in range(4):
            if not official_url(str(target), 'audits'):
                raise ValueError('Official OAG HTTPS origin required')
            connection = self._client._client_for(str(target))
            with connection.stream(method, target, follow_redirects=False,
                                   timeout=self.TIMEOUT_SECONDS) as response:
                if response.status_code in (301, 302, 303, 307, 308):
                    target = response.url.join(response.headers['location'])
                    continue
                response.raise_for_status()
                body = bytearray()
                for chunk in response.iter_bytes():
                    body.extend(chunk)
                    if len(body) > LISTING_MAX_BYTES:
                        raise ValueError('Publisher page is larger than allowed')
                headers = {k: v for k, v in response.headers.items()
                           if k not in ('content-encoding', 'content-length', 'transfer-encoding')}
                return httpx.Response(response.status_code, headers=headers,
                                      content=bytes(body), request=response.request)
        raise ValueError('Official redirect limit exceeded')
