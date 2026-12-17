"""Observation-only link discovery. This module has no network client."""
import hashlib
import re
from urllib.parse import urljoin, urlsplit
from extract_facts import Visible
from public_source import _target

# Explicitly reviewed aliases only. Never infer domain ownership from suffixes.
ALIASES = {}
REPOSITORIES = {}
TYPES = (("billing", {"billing", "quota", "quotas", "reset", "limits"}),
         ("api", {"openapi", "swagger", "api"}), ("sdk", {"sdk", "sdks"}),
         ("documentation", {"docs", "documentation", "reference"}))


class Links(Visible):
    def __init__(self):
        super().__init__()
        self.links = []

    def handle_starttag(self, tag, attrs):
        super().handle_starttag(tag, attrs)
        if tag == "a" and not self.blocked and len(self.links) < 256:
            targets = [value for key, value in attrs if key == "href"]
            if len(targets) == 1 and targets[0]:
                self.links.append(targets[0])

    def handle_data(self, data):
        pass


def classify(plan, origin, href):
    if (len(href) > 512 or not href.isascii() or not href.isprintable()
            or any(c in href for c in " ?\\%") or href.startswith("//")):
        return None
    url = urljoin(origin, href.split("#")[0])
    parts = urlsplit(url)
    host = (parts.hostname or "").lower()
    if parts.scheme != "https" or parts.netloc.lower() != host:
        return None
    if not re.fullmatch(r"/[a-zA-Z0-9._/-]{1,256}", parts.path):
        return None
    if any(segment in {".", "..", ""} for segment in parts.path.strip("/").split("/")):
        return None
    path = parts.path.rstrip("/")
    url = f"https://{host}{path}"
    _target(url)
    if url in REPOSITORIES.get(plan["id"], ()):
        return url, "repository"
    home = urlsplit(origin).hostname
    host = ALIASES.get(plan["id"], {}).get(host, host)
    if host != home:
        return None
    tokens = set(re.split(r"[^a-z0-9]+", path.lower()))
    for kind, words in TYPES:
        if tokens & words:
            return f"https://{host}{path}", kind
    return None


def candidates(plan, pages, today, known=()):
    """Return a bounded, ordered list keyed independently of observation dates."""
    found = {}
    existing = {url.rstrip("/") for url in pages}
    for origin in sorted(pages)[:4]:
        parser = Links()
        try:
            parser.feed(pages[origin][:131072])
            parser.close()
        except (AssertionError, ValueError):
            continue
        for link in parser.links:
            try:
                target = classify(plan, origin, link)
            except ValueError:
                continue
            if target and target[0] not in existing:
                found[target[0]] = target[1]
    rows = []
    for url, kind in sorted(found.items(), key=lambda x: (x[1] != "billing", x[0])):
        for rule in sorted(plan["rules"], key=lambda r: r["id"]):
            gaps = []
            if rule.get("aggregation") in (None, "pending"):
                gaps.append("aggregation")
            if rule["window"] in {"day", "week", "month", "year"} and (
                    rule.get("resetZone") in (None, "unknown") or not rule.get("resetBasis")):
                gaps.append("reset")
            sources = [plan["source"]["url"], *rule.get("termEvidence", {}).get("urls", [])]
            sources.extend(c["url"] for c in rule.get("fieldEvidence", {}).get("citations", []))
            if not gaps or url in {v.split("#")[0].rstrip("/") for v in sources}:
                continue
            identity = "\n".join((plan["id"], rule["id"], url))
            key = hashlib.sha256(identity.encode()).hexdigest()
            if key not in known:
                rows.append(dict(id=key, provider=plan["provider"], plan=plan["id"],
                                 rule=rule["id"], url=url, kind=kind, relevance=gaps,
                                 confidence="medium" if kind == "billing" else "low",
                                 discovered=today.isoformat(), retrieval="unapproved"))
            if len(rows) == 8:
                return rows
    return rows
