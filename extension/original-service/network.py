"""Public-image retrieval with DNS-pinned HTTPS, no cookies, redirects revalidated."""
import base64
import ipaddress
import json
import os
import socket
import ssl
import http.client
from urllib.parse import urlsplit, urljoin
import httpx


def public_url(url):
    p = urlsplit(url)
    if p.scheme != 'https' or not p.hostname or p.username or p.password or p.port not in (None, 443):
        raise ValueError('Only public HTTPS URLs are supported')
    hosts = socket.getaddrinfo(p.hostname, 443, type=socket.SOCK_STREAM)
    addresses = list(dict.fromkeys(h[4][0] for h in hosts))
    if not addresses or any(not ipaddress.ip_address(address).is_global for address in addresses):
        raise ValueError('Private or special-use addresses are not supported')
    return p, addresses[0]


def public_image(url):
    for _ in range(4):
        p, address = public_url(url)
        raw = socket.create_connection((address, 443), timeout=20)
        connection = http.client.HTTPSConnection(p.hostname, timeout=20)
        connection.sock = ssl.create_default_context().wrap_socket(raw, server_hostname=p.hostname)
        try:
            connection.request('GET', p.path+('?' + p.query if p.query else ''), headers={'Accept':'image/jpeg,image/png,image/webp', 'User-Agent':'Sightlines-Image-Matcher/1.0'})
            response = connection.getresponse()
            if response.status in (301, 302, 303, 307, 308):
                url = urljoin(url, response.getheader('location', ''))
                continue
            if response.status != 200:
                raise ValueError('Public image could not be fetched: HTTP '+str(response.status))
            data = response.read(8*1024*1024+1)
            if len(data) > 8*1024*1024:
                raise ValueError('Image exceeds 8 MiB')
            return data
        finally:
            connection.close()
    raise ValueError('Too many redirects')


def search(image):
    key = os.environ.get('SERPAPI_API_KEY')
    if not key:
        raise ValueError('SERPAPI_API_KEY is not configured on the local service')
    if len(image) > 500_000:
        raise ValueError('Search variation exceeds documented 500 KB upload limit')
    # Documented image upload API; invoked only by an explicit search request.
    with httpx.Client(timeout=45, follow_redirects=False) as client:
        response = client.post('https://serpapi.com/image', data={'api_key':key}, files={'image':('search.jpg',image,'image/jpeg')})
        response.raise_for_status()
        image_id = response.json().get('image_id')
        if not image_id:
            raise ValueError('Search provider returned no image ID')
        result = client.get('https://serpapi.com/search.json', params={'engine':'google_lens','image_id':image_id,'api_key':key})
        result.raise_for_status()
        data = result.json()
    if data.get('error'):
        raise ValueError('Search provider reported an error')
    rows = []
    for row in data.get('visual_matches', []):
        url = row.get('image')
        if not isinstance(url, str) or not url.startswith('https://'):
            continue
        rows.append({'imageUrl':url, 'sourcePage':row.get('link'), 'thumbnail':row.get('thumbnail'),
                     'width':row.get('image_width'), 'height':row.get('image_height'), 'title':row.get('title')})
    return rows[:30]
