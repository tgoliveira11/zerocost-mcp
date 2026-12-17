"""Read the MIT Stack on a Budget index. No candidate host is ever contacted."""

import datetime as dt
from decimal import Decimal
import gzip
import hashlib
import http.client
import io
import re
import tarfile
import time
import sys
from urllib.parse import urlsplit

REPO = "255kb/stack-on-a-budget"
# MIT, Copyright (c) 2016-present Guillaume Monnet. Re-review any change.
LICENSE_SHA256 = "3ddbb33d1c4c19a8fab48fb6c01abd05ddd2ac374206c20e49c678ca9adac6bb"
MAX_BYTES = 2 * 1024 * 1024
CAPABILITIES = {
    "emailing": "email", "serverless-app-hosting": "serverless",
    "user-authentication": "authentication", "app-hosting": "web-hosting",
    "continuous-integration-delivery": "ci", "static-app-hosting": "static-hosting",
    "messaging-queue-services": "messaging", "database-hosting": "database",
}
# Only accept a named counter with an explicit time window in the Free tier row.
LIMIT = re.compile(
    r"(?<![\w.,$+-])(?P<num>[1-9]\d{0,2}(?:,\d{3})+|[1-9]\d{0,11}(?:\.\d{1,3})?)"
    r"\s*(?P<mult>million|thousand|[km])?\s+(?:free\s+)?"
    r"(?P<metric>api calls|api requests|requests|events|errors|emails|e-mails|credits|"
    r"messages|active users|page crawls|searches|checks|build minutes|compute minutes|"
    r"minutes|min|hours|invocations|sessions|transactions|builds|visits|page views)"
    r"(?:\s*/\s*|\s+(?:per |each |every )?)(?P<window>day|month|week|year)(?:ly)?\b",
    re.I | re.ASCII,
)
EXCLUDE = re.compile(
    r"\b(?:trial|introductory|temporary|expires?|first \d+ (?:days?|months?|years?)|"
    r"one[- ]time|on signup|discontinued|retired|shut down)\b", re.I,
)
NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9 .&+-]{0,59}")
LINK = re.compile(r"^\[(?:Pricing|Product) page\]\((https://[A-Za-z0-9./_~-]{4,350})\)", re.I)
HOST = re.compile(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}")


def _get(host, path, maximum, deadline):
    remaining = deadline - time.monotonic()
    if remaining <= 0:
        raise TimeoutError("Index deadline expired")
    conn = http.client.HTTPSConnection(host, timeout=min(8, remaining))
    try:
        headers = {"User-Agent": "ZeroCost-MCP-discovery", "Accept-Encoding": "identity"}
        if host == "api.github.com":
            headers["Accept"] = "application/vnd.github.sha"
        conn.request("GET", path, headers=headers)
        response = conn.getresponse()
        if response.status != 200 or response.getheader("Retry-After"):
            raise ValueError("Index unavailable")
        data = bytearray()
        while len(data) <= maximum:
            chunk = response.read1(min(32768, maximum + 1 - len(data)))
            if time.monotonic() > deadline:
                raise TimeoutError("Index deadline expired")
            if not chunk:
                return bytes(data)
            data.extend(chunk)
        raise ValueError("Index too large")
    finally:
        conn.close()


def _pages(payload, sha):
    # Bounded memory only. No checkout, extraction to disk, imports or link resolution.
    with gzip.GzipFile(fileobj=io.BytesIO(payload)) as compressed:
        raw = compressed.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ValueError("Index too large")
    prefix = f"stack-on-a-budget-{sha}/"
    entries = {}
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:") as archive:
        for i, member in enumerate(archive):
            if i >= 256:
                raise ValueError("Too many index members")
            if member.isdir():
                continue
            if not member.isfile() or member.sparse or not member.name.startswith(prefix):
                raise ValueError("Invalid index member")
            path = member.name[len(prefix):]
            if path != "LICENSE.md" and not re.fullmatch(r"pages/[a-z0-9-]{1,60}\.md", path):
                continue
            if path in entries or member.size > 262144:
                raise ValueError("Invalid index page")
            entries[path] = archive.extractfile(member).read()
    if hashlib.sha256(entries.pop("LICENSE.md", b"")).hexdigest() != LICENSE_SHA256:
        print("Index license changed. Check current source terms before reuse.", file=sys.stderr)
    if not entries:
        raise ValueError("No index pages")
    return {k: v.decode("utf-8") for k, v in entries.items()}


def _key(name):
    return re.sub("[^a-z0-9]", "", name.lower())


def _host(url):
    return (urlsplit(url).hostname or "").removeprefix("www.")


def _rows(page):
    name = url = ""
    for line_no, line in enumerate(page.splitlines(), 1):
        if line.startswith("#"):
            name = line[3:].strip() if line.startswith("## ") else ""
            url = ""
        elif match := LINK.match(line):
            url = match[1]
        elif re.match(r"^[-*] \*Free tier\*:", line, re.I):
            if (NAME.fullmatch(name) and url and len(line) <= 1024
                    and not EXCLUDE.search(line) and (match := LIMIT.search(line))):
                yield name, url, line_no, match
            name = url = ""


def _candidates(plans, pages, sha, today):
    names = {_key(p["provider"]) for p in plans}
    names.update(_key(alias) for alias in ("AWS", "Amazon Web Services")
                 if names.intersection({"aws", "amazonwebservices"}))
    hosts = {_host(p["source"]["url"]) for p in plans}
    ids = {p["id"] for p in plans}
    result = []
    for path, page in sorted(pages.items()):
        category = path[6:-3]
        if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", category):
            continue
        for name, url, line, match in _rows(page):
            host = _host(url)
            if (not HOST.fullmatch(host) or host.split(".")[-1] in
                    {"invalid", "internal", "local", "test", "localhost", "example", "onion"}
                    or host in {"github.com", "gitlab.com", "bit.ly", "t.co"}
                    or ".." in url or _key(name) in names or _key(name.split(" ")[0]) in names
                    or any(host == h or host.endswith("." + h) or h.endswith("." + host)
                           for h in hosts)):
                continue
            pid = "index-" + re.sub("[^a-z0-9]+", "-", host)
            if len(pid) > 65 or pid in ids:
                continue
            mult = (match["mult"] or "").lower()
            amount = Decimal(match["num"].replace(",", "")) * {
                "k": 1000, "thousand": 1000, "m": 1000000, "million": 1000000,
            }.get(mult, 1)
            if amount != int(amount) or amount > 10**15 or ("." in match["num"] and not mult):
                continue
            metric = match["metric"].lower().replace(" ", "-").replace("e-mails", "emails")
            if metric == "min":
                metric = "minutes"
            unit = ("minutes" if metric.endswith("minutes") else
                    metric if metric in {"credits", "hours"} else "count")
            result.append({
                "id": pid, "provider": name, "name": "Free tier (unverified)",
                "regions": ["unknown"], "capabilities": [CAPABILITIES.get(category, category)],
                "commercial": "unknown", "card": "unknown", "overage": "unknown", "trial": "unknown",
                "source": {
                    "method": "automatic", "rights": "pending", "reviewer": None, "url": url,
                    "locator": f"https://github.com/{REPO}/blob/{sha}/{path}#L{line}",
                    "checkedAt": today.isoformat(), "reviewDue": (today + dt.timedelta(days=7)).isoformat(),
                },
                "rules": [{
                    "id": pid + "-quota", "limit": str(int(amount)), "metric": metric,
                    "window": match["window"].lower(), "unit": unit, "scope": "account",
                    "aggregation": "pending", "resetZone": "unknown",
                    "condition": "Index estimate only. Account scope is assumed. Verify the plan, eligibility, pooling, reset and charges with the provider.",
                }],
            })
            names.add(_key(name))
            hosts.add(host)
            ids.add(pid)
    return result


def discover(plans: list[dict]) -> list[dict]:
    """Return pending suggestions absent from plans. Pass [] for a fresh index view."""
    deadline = time.monotonic() + 15
    sha = _get("api.github.com", f"/repos/{REPO}/commits/master", 64, deadline).decode().strip()
    if not re.fullmatch("[a-f0-9]{40}", sha):
        raise ValueError("Unpinned discovery revision")
    payload = _get("codeload.github.com", f"/{REPO}/tar.gz/{sha}", MAX_BYTES, deadline)
    return _candidates(plans, _pages(payload, sha), sha, dt.datetime.now(dt.timezone.utc).date())
