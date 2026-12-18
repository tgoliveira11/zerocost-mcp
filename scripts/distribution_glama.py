"""Observe one public connector. No login, redirects, discovery, or endpoint probes."""
from dataclasses import dataclass
from html.parser import HTMLParser
from http.client import HTTPSConnection
import os
import json
from scripts.distribution_gate import cleared, production_ready, github
import sys
import time

from scripts.distribution_manifest import ENDPOINT, NAME, check, current
from scripts.distribution_registry import inspect

HOST = "glama.ai"
PATH = "/mcp/connectors/" + NAME
URL = "https://" + HOST + PATH
LIMIT = 2 * 1024 * 1024


@dataclass(frozen=True)
class Observation:
    status: str
    version: str = "UNVERIFIED"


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
                or row.get("aria-hidden") == "true" or (row.get("type") or "").lower() == "hidden"
                or any(x in row.get("style", "").lower().replace(" ", "") for x in ("display:none","visibility:hidden"))):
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


def follow(sha, *, after_job=False):
    # Only on an operator workstation, never hold a hosted runner open.
    check(cleared(os.environ) and sys.stdin.isatty() and "CI" not in os.environ and "GITHUB_ACTIONS" not in os.environ)
    record = current(sha)
    start = time.monotonic()
    for minute in ((65, 195) if after_job else (0, 65, 195)):
        time.sleep(max(0, start + minute * 60 - time.monotonic()))
        check(time.monotonic() - start < (minute + 5) * 60)
        check(cleared(os.environ) and current(sha) == record)
        registry = inspect(record)
        check(registry.status == "ACTIVE")
        production_ready(record)
        result = observe(record.version)
        print("Glama", result.status, result.version, flush=True)
        if result.status == "DUPLICATE" or result.version == "VERIFIED":
            break
        if minute != 195:
            print("PENDING next local check", flush=True)
    from scripts.distribution_report import summary
    phase = "VERIFIED" if result.version == "VERIFIED" else "OWNER ALERT · INCOMPLETE"
    print(summary(record, registry, result, phase), flush=True)
    return result


def watch(sha, url):
    from scripts.distribution_gate import official, runs, WORKFLOW
    check(cleared(os.environ) and sys.stdin.isatty() and "CI" not in os.environ and "GITHUB_ACTIONS" not in os.environ)
    for _ in range(30):
        time.sleep(30)
        check(cleared(os.environ))
        rows = runs(WORKFLOW, sha)
        if not rows:
            continue
        check(len(rows) == 1 and official(rows[0]) and rows[0]["html_url"] == url
              and rows[0]["run_attempt"] == 1 and rows[0]["head_sha"] == sha)
        if rows[0]["status"] == "completed":
            check(rows[0]["conclusion"] == "success")
            jobs = json.loads(github(f"actions/runs/{int(rows[0]['id'])}/jobs"))["jobs"]
            if any(step["name"] == "Glama version verified" and step["conclusion"] == "success"
                   for job in jobs for step in job["steps"]):
                return Observation("VISIBLE", "VERIFIED")
            return follow(sha, after_job=True)
    raise TimeoutError()


if __name__ == "__main__":
    try:
        check(len(sys.argv) == 2)
        check(follow(sys.argv[1]).version == "VERIFIED")
    except Exception:
        raise SystemExit("Glama verification incomplete. Owner review required.") from None
