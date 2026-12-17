"""Read one approved public HTML document, without credentials or proxies.

Internal CI adapter only. The caller selects an official provider URL from the
merged data/references.json after collection review. Never pass user, issue,
PR, discovery or model input. Never follow links from document contents.
"""
import http.client
import ipaddress
import re
import socket
import ssl
import subprocess
import time
from urllib.parse import urljoin, urlsplit

MAX_BYTES = 3 * 1024 * 1024
MAX_REDIRECTS = 2
TIMEOUT = 8
TOTAL_SECONDS = 24
DOMAIN = re.compile(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}")


def _check(ok):
    if not ok:
        raise ValueError("Unsafe or unsupported provider response")


def _clean(value):
    _check(isinstance(value, str) and 0 < len(value) <= 2048
           and value.isascii() and value.isprintable()
           and not any(c in value for c in (" ", "\\", "#")))


def _target(url):
    _clean(url)
    target = urlsplit(url)
    _check(target.scheme == "https" and len(target.netloc) <= 253
           and DOMAIN.fullmatch(target.netloc))
    return target.netloc, (target.path or "/") + ("?" + target.query if target.query else "")


def _resolve(host):
    # Reject a mixed answer set rather than falling back to another address.
    rows = socket.getaddrinfo(host + ".", 443, socket.AF_INET, socket.SOCK_STREAM)
    _check(rows)
    for row in rows:
        ip = ipaddress.IPv4Address(row[4][0])
        _check(ip.is_global and not ip.is_multicast and not ip.is_reserved
               and not ip.is_loopback and not ip.is_link_local and not ip.is_unspecified)
    return rows[0][4][0]


def _timeout(deadline):
    remaining = deadline - time.monotonic()
    if remaining <= 0:
        raise TimeoutError("Provider deadline exceeded")
    return min(TIMEOUT, remaining)


class _PinnedHTTPS(http.client.HTTPSConnection):
    def __init__(self, host, address, deadline):
        # Avoid environment-driven key logging and client authentication.
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        context.load_default_certs()
        super().__init__(host, 443, timeout=_timeout(deadline), context=context)
        self.address = address
        self.deadline = deadline

    def connect(self):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as raw:
            raw.settimeout(_timeout(self.deadline))
            raw.connect((self.address, 443))
            _check(raw.getpeername() == (self.address, 443))
            raw.settimeout(_timeout(self.deadline))
            self.sock = self._context.wrap_socket(raw, server_hostname=self.host)


def _html(response, deadline):
    headers = response.headers
    _check(len(headers.get_all("Content-Type", [])) == 1
           and headers.get_content_type() in {"text/html", "application/xhtml+xml"})
    encoding = response.getheader("Content-Encoding", "identity").lower()
    _check(encoding in ("identity", "br", "gzip"))
    length = response.getheader("Content-Length")
    transfer = response.getheader("Transfer-Encoding")
    _check(transfer is None or (transfer.lower() == "chunked" and length is None))
    if length is not None:
        _check(re.fullmatch(r"[0-9]{1,10}", length) and int(length) <= MAX_BYTES)
    data = bytearray()
    while True:
        _timeout(deadline)
        chunk = response.read1(min(65536, MAX_BYTES + 1 - len(data)))
        if not chunk:
            break
        data.extend(chunk)
        _check(len(data) <= MAX_BYTES)
    _check(data and (length is None or len(data) == int(length)))
    _check(headers.get_content_charset("utf-8") in {"utf-8", "utf8", "us-ascii"})
    if encoding != "identity":
        # Use the pinned Node runtime with a separate output cap. Provider bytes
        # enter only via stdin. Never interpolate document text in executable code.
        decoder = """
        const z = require('node:zlib');
        const input = require('node:fs').readFileSync(0);
        const decode = process.argv[1] === 'br' ? z.brotliDecompressSync : z.gunzipSync;
        const result = decode(input, {maxOutputLength: Number(process.argv[2]), info: true});
        if (result.engine.bytesWritten !== input.length) process.exit(1);
        process.stdout.write(result.buffer);
        """
        try:
            data = subprocess.run(["node", "-e", decoder, encoding, str(MAX_BYTES)],
                input=bytes(data), stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                check=True, timeout=_timeout(deadline)).stdout
        except subprocess.SubprocessError as exc:
            raise ValueError("Invalid or oversized compressed provider response") from exc
        _check(0 < len(data) <= MAX_BYTES)
    return data.decode("utf-8-sig")


def read_page(url: str) -> str:
    """Fetch a reviewed URL once. The next scheduled scan retries failures."""
    original, _ = _target(url)
    deadline = time.monotonic() + TOTAL_SECONDS
    seen = set()
    for hop in range(MAX_REDIRECTS + 1):
        host, path = _target(url)
        _check(host == original and url not in seen)
        seen.add(url)
        _timeout(deadline)
        address = _resolve(host)
        conn = _PinnedHTTPS(host, address, deadline)
        try:
            conn.request("GET", path, headers={
                "User-Agent": "ZeroCost-MCP-Catalog/1.0",
                "Accept": "text/html, application/xhtml+xml",
                "Accept-Encoding": "identity",
                "Connection": "close",
            })
            with conn.getresponse() as response:
                if response.status in {301, 302, 303, 307, 308}:
                    locations = response.headers.get_all("Location", [])
                    _check(hop < MAX_REDIRECTS and len(locations) == 1)
                    _clean(locations[0])
                    url = urljoin(url, locations[0])
                    continue
                _check(response.status == 200)
                return _html(response, deadline)
        finally:
            conn.close()
    raise ValueError("Provider redirect limit exceeded")
