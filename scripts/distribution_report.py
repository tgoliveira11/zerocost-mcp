"""Redacted evidence and a network-free replay of the historical distribution."""
from datetime import datetime, timezone
import os
from pathlib import Path
import sys

from scripts.distribution_manifest import HISTORICAL, REPO, check, verify
from scripts.distribution_glama import URL, Observation, parse
from scripts.distribution_registry import HOST, ROOT, compare, document

BASE = "2ad3e41ee94141f600fd2d6d631ece30bcd0a213"
ARCHIVE = "002bd37983c42d8082984c215ea09caa107830e540b82865d941bc2947216049"


def summary(record, registry, glama, phase):
    stamp = datetime.now(timezone.utc).isoformat(timespec="seconds")
    # Only verified release metadata and internal enums. Never include response bodies.
    return f"""### Distribution · {phase} · {stamp}

[Release {record.release_id}](https://github.com/{REPO}/releases/tag/{record.tag}) · {record.version}

- Commit SHA `{record.sha}`
- Archive SHA256 `{record.archive}`
- Manifest SHA256 `{record.manifest}`
- [Registry exact](https://{HOST}{ROOT}{record.version}) {registry.status} · latest {registry.latest}
- [Glama connector]({URL}) {glama.status} · version {glama.version}
"""


def report(record, registry, glama):
    pending = registry.status == "ACTIVE" and glama.version != "VERIFIED" and glama.status != "DUPLICATE"
    phase = "PENDING local observation" if pending else (
        "VERIFIED" if registry.status == "ACTIVE" and glama.version == "VERIFIED" else "HOLD")
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as target:
        print(summary(record, registry, glama, phase), file=target)
    if pending:
        print("::warning::Owner action required. Glama version pending local verification.")


def replay(release, tag, archive, sums, exact, latest, page):
    check(tag["ref"] == "refs/tags/v1.9.0-rc.1" and tag["object"]["type"] == "commit")
    record = verify(release, BASE, tag["object"]["sha"], archive, sums)
    check(record.release_id == 487258298 and record.tag == "v1.9.0-rc.1"
          and record.archive == ARCHIVE and record.manifest == HISTORICAL)
    registry = compare(record, exact, lambda: latest)
    check(registry.status == "ACTIVE" and registry.latest == "YES")
    glama = parse(page, record.version)
    check(glama == Observation("VISIBLE", "UNVERIFIED"))
    return summary(record, registry, glama, "HISTORICAL REPLAY")


if __name__ == "__main__":
    try:
        check(len(sys.argv) == 8)
        inputs = [Path(name).read_bytes() for name in sys.argv[1:]]
        for i in (0,1,4,5):
            inputs[i] = document(inputs[i])
        print(replay(*inputs))
    except Exception:
        raise SystemExit("Historical replay HOLD. Check the seven saved public inputs.") from None
