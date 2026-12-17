"""Public release evidence for the production build only. No credentials or redirects."""
from http.client import HTTPSConnection
import json
import re

REPOSITORY = "tgoliveira11/zerocost-mcp"
MAX_BYTES = 512 * 1024


def public_json(resource):
    connection = HTTPSConnection("api.github.com", timeout=5)
    try:
        connection.request("GET", f"/repos/{REPOSITORY}/{resource}", headers={
            "Accept": "application/vnd.github+json",
            "User-Agent": "zerocost-release-verification",
        })
        response = connection.getresponse()
        if response.status != 200:
            raise ValueError("Public release evidence unavailable")
        body = response.read(MAX_BYTES + 1)
        if len(body) > MAX_BYTES:
            raise ValueError("Public evidence too large")
        return json.loads(body)
    finally:
        connection.close()


def verify_publication(sha, version):
    if (not re.fullmatch(r"[a-f0-9]{40}", sha)
            or not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+(?:-rc\.[0-9]+)?", version)):
        raise ValueError("Invalid deployment identity")
    tag = "v" + version
    release = public_json("releases/tags/" + tag)
    if not (release["draft"] is False and release["published_at"]
            and release["prerelease"] is ("-rc." in version)
            and release["name"] == release["tag_name"] == tag
            and release["target_commitish"] == sha
            and release["author"]["login"] == "github-actions[bot]"
            and release["body"].rstrip().endswith("\nPublished commit " + sha)):
        raise ValueError("Deployment does not match an official publication")
    assets = release["assets"]
    if not (len(assets) == 2 and {a["name"] for a in assets}
            == {"SHA256SUMS", f"zerocost-mcp-{version}.tgz"}
            and all(a["state"] == "uploaded" and a["size"] > 0 and
                    re.fullmatch(r"sha256:[a-f0-9]{64}", a["digest"]) for a in assets)):
        raise ValueError("Incomplete release artifacts")
    ref = public_json("git/ref/tags/" + tag)
    if not (ref["ref"] == "refs/tags/" + tag and ref["object"]["type"] == "commit"
            and ref["object"]["sha"] == sha):
        raise ValueError("Published tag differs from production commit")


def authorize_build(env, version, args):
    if args != ["--production"]:
        if args not in ([], ["--config"], ["--check"]) or any(
                env.get(key) for key in ("VERCEL", "VERCEL_ENV", "VERCEL_GIT_COMMIT_REF", "VERCEL_GIT_COMMIT_SHA")):
            raise SystemExit("Only explicit production mode is permitted on Vercel")
        return
    if env.get("VERCEL") != "1":
        raise SystemExit("Missing production environment")
    if (env.get("VERCEL_ENV") != "production" or
            env.get("VERCEL_GIT_COMMIT_REF") != "vercel-production"):
        raise SystemExit("Only the production release branch is eligible")
    try:
        verify_publication(env.get("VERCEL_GIT_COMMIT_SHA", ""), version)
    except (ValueError, KeyError, TypeError, AttributeError, OSError) as exc:
        raise SystemExit("Cannot establish exact public release evidence") from exc
