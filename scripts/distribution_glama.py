"""Observe one public connector. No login, redirects, discovery, or endpoint probes."""
from dataclasses import dataclass
from html.parser import HTMLParser
from http.client import HTTPSConnection

from scripts.distribution_manifest import ENDPOINT, NAME, check

HOST = "glama.ai"
PATH = "/mcp/connectors/" + NAME
URL = "https://" + HOST + PATH
LIMIT = 2 * 1024 * 1024


@dataclass(frozen=True)
class Observation:
    status: str
    version: str = "UNVERIFIED"

    @property
    def accepted(self):
        return self.status == "VISIBLE" and self.version in ("VERIFIED", "UNVERIFIED")


class Connector(HTMLParser):
    def __init__(self):
        super().__init__()
        self.hidden = []
        self.canonical = []
        self.fields = {}
        self.tag = self.label = self.value = ""

    def handle_starttag(self, tag, attrs):
        row = dict(attrs)
        if tag in ("link", "input", "dd", "dt"):
            check(len(attrs) == len(row))
        if (self.hidden or tag in ("script", "style", "template", "noscript") or "hidden" in row
                or (row.get("aria-hidden") or "").lower() == "true" or (row.get("type") or "").lower() == "hidden"
                or any(x in "".join((row.get("style") or "").lower().split()) for x in ("display:none","visibility:hidden"))):
            if tag not in "area base br col embed hr img input link meta param source track wbr".split():
                self.hidden.append(tag)
            return
        if tag == "link" and "canonical" in row.get("rel", "").lower().split():
            self.canonical.append(row.get("href"))
        if tag in ("dt", "dd"):
            self.tag, self.value = tag, ""
        if tag == "input" and self.tag == "dd" and "readonly" in row:
            self.value += row.get("value", "")

    def handle_data(self, data):
        if self.tag and not self.hidden:
            self.value += data

    def handle_endtag(self, tag):
        if self.hidden:
            if self.hidden[-1] == tag:
                self.hidden.pop()
            return
        if tag != self.tag:
            return
        if tag == "dt":
            self.label = self.value.strip().lower()
        elif tag == "dd":
            self.fields.setdefault(self.label, []).append(self.value.strip())
            self.label = ""
        self.tag = ""


def parse(body, version):
    page = Connector()
    page.feed(body.decode("utf-8"))
    page.close()
    endpoints = page.fields.get("url", [])
    versions = [v for k in ("version", "server version", "registry version") for v in page.fields.get(k, [])]
    if any(len(field) > 1 for field in (page.canonical, endpoints, versions)):
        return Observation("DUPLICATE")
    if not page.canonical or not endpoints or not endpoints[0]:
        return Observation("UNAVAILABLE")
    if page.canonical != [URL] or endpoints != [ENDPOINT]:
        return Observation("STALE")
    if not versions or not versions[0]:
        return Observation("VISIBLE")
    if versions != [version]:
        return Observation("STALE", "MISMATCH")
    return Observation("VISIBLE", "VERIFIED")


def observe(version):
    conn = HTTPSConnection(HOST, timeout=8)
    try:
        conn.request("GET", PATH, headers={"Accept": "text/html", "Cache-Control": "no-cache"})
        response = conn.getresponse()
        if response.status == 404:
            return Observation("MISSING")
        check(response.status == 200 and response.headers.get_content_type() == "text/html")
        body = response.read(LIMIT + 1)
        check(len(body) <= LIMIT)
        return parse(body, version)
    except Exception:
        return Observation("UNAVAILABLE")
    finally:
        conn.close()
