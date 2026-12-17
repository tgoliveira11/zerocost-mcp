"""Owner-local recovery of an existing pair. Never stage or deploy a SHA."""
import json
import os
from pathlib import Path
import re
import stat
import sys
from http.client import HTTPSConnection
from time import time

if __package__:
    from .release import reference
    from .handover_vercel import production
else:
    from release import reference
    from handover_vercel import production


def credential():
    root = Path.home() / ".zerocost-mcp-owner"
    directory = root.lstat()
    if (not stat.S_ISDIR(directory.st_mode) or directory.st_uid != os.getuid()
            or stat.S_IMODE(directory.st_mode) != 0o700):
        raise ValueError()
    fd = os.open(root / "operations.key", os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as file:
        info = os.fstat(fd)
        if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid()
                or info.st_nlink != 1 or stat.S_IMODE(info.st_mode) != 0o600):
            raise ValueError()
        key = file.read(65).decode("ascii")
    if not re.fullmatch("[0-9a-f]{64}", key):
        raise ValueError()
    return key


def call(action, pair=None):
    headers = {"User-Agent": "ZeroCost-MCP-Owner/1.0", "Cache-Control": "no-store",
               "Authorization": "Bearer " + credential()}
    if pair:
        headers.update({"x-release-sha": pair["previous"], "x-candidate-sha": pair["candidate"],
                        "x-release-id": str(pair["releaseId"])})
    conn = HTTPSConnection("zerocost-fleet.tgoliveira11.workers.dev", timeout=8)
    try:
        start = time()
        conn.request("POST", "/operations/handover/" + action, body=b"", headers=headers)
        response = conn.getresponse()
        if action == "inspect":
            if (response.status != 200 or not start - 5 <=
                    int(response.getheader("x-ledger-read-at")) / 1000 <= time() + 5):
                raise ValueError()
            return json.loads(response.read(2048))
        if response.status != 204:
            raise ValueError()
    finally:
        conn.close()


def recover(action, expected):
    if action not in ("confirm", "rollback") or not re.fullmatch("[0-9a-f]{40}", expected):
        raise ValueError()
    pair = call("inspect")
    if (pair["candidate"] != expected or pair["phase"] not in ("staged", "confirmed", "rolled_back")
            or not re.fullmatch("[0-9a-f]{40}", pair["previous"])
            or pair["previous"] == expected or type(pair["releaseId"]) is not int
            or pair["releaseId"] <= 0):
        raise ValueError()
    active = production()
    if action == "confirm" and (active != expected or pair["phase"] == "rolled_back"):
        raise ValueError()
    if active not in (expected, pair["previous"]):
        raise ValueError()
    if action == "rollback" and reference("heads/vercel-production") != expected:
        raise ValueError()
    # Rollback admits the old deployment before the operator switches aliases.
    # The candidate remains valid for 30 minutes. Never refresh this deadline.
    started = int(time()*1000)
    call(action, pair)
    final = call("inspect")
    target = expected if action == "confirm" else pair["previous"]
    phase = "confirmed" if action == "confirm" else "rolled_back"
    if (final["phase"] != phase or final["previous"] != pair["previous"]
            or type(final["expiresAt"]) is not int
            or (pair["phase"] == phase and final["expiresAt"] != pair["expiresAt"])
            or (pair["phase"] != phase and not started - 5000 <=
                final["expiresAt"] - 1800000 <= time()*1000 + 5000)
            or final["primary"] != target or final["releaseId"] != pair["releaseId"]
            or final["candidate"] != expected):
        raise ValueError()
    return final["expiresAt"]


if __name__ == "__main__":
    try:
        if (len(sys.argv) != 3 or not sys.stdin.isatty() or "CI" in os.environ
                or any(k.startswith("VERCEL") for k in os.environ)):
            raise ValueError()
        print("Grace deadline (UTC epoch milliseconds)", recover(*sys.argv[1:]))
    except Exception:
        sys.exit("Recovery unconfirmed. Verify the deployment and existing pair before retrying.")
