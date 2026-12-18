"""Read-only release handover evidence. Requires the installed Vercel CLI on PATH."""
import json
import os
import re
import subprocess

_ERROR = "Production deployment evidence unavailable or inconsistent"
_NAME = "zerocost-mcp"
_REF = "vercel-production"
_OWNER = "tgoliveira11"
_ALIASES = {"zerocost.tgoliveira11.tech", "zerocost-mcp.vercel.app"}
_FLEET = {"ZEROCOST_FLEET", "ZEROCOST_FLEET_ORIGIN", "ZEROCOST_FLEET_TOKEN",
          "ZEROCOST_FLEET_SHA"}


class DeploymentPending(ValueError):
    """A known in-flight state, never sufficient to establish readiness."""

    def __init__(self, sha):
        super().__init__(_ERROR)
        self.sha = sha


def _require(condition):
    if not condition:
        raise ValueError(_ERROR)


def _metadata(path, team):
    # No shell, API writes, secret decryption, CLI output forwarding or package install.
    # A handover process may hold separate coordinator secrets. Do not pass them on.
    allowed = ("PATH", "HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "TMPDIR",
               "USERPROFILE", "APPDATA", "LOCALAPPDATA", "SYSTEMROOT", "VERCEL_TOKEN")
    env = {key: os.environ[key] for key in allowed if key in os.environ}
    result = subprocess.run(
        ["vercel", "api", path, "--scope", team],
        stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        env={**env, "VERCEL_TELEMETRY_DISABLED": "1"},
        timeout=20, check=True,
    )
    _require(len(result.stdout) <= 4 * 1024 * 1024)
    value = json.loads(result.stdout)
    _require(isinstance(value, dict) and "error" not in value)
    return value


def _verify_source(target, deployment, link):
    # Match both snapshots, rejecting even partial contradictions in the Git metadata.
    sha = deployment["meta"]["githubCommitSha"]
    _require(re.fullmatch(r"[a-f0-9]{40}", sha))
    expected = {"githubCommitOrg": _OWNER, "githubCommitRepo": _NAME,
                "githubCommitRef": _REF, "githubCommitSha": sha}
    seen = set()
    for snapshot in (target, deployment):
        meta = snapshot["meta"]
        _require(meta["githubCommitSha"] == sha)
        for key, value in expected.items():
            if key in meta:
                _require(meta[key] == value)
                seen.add(key)
        source = snapshot.get("gitSource") or {}
        _require(source.get("type", "github") == "github" and source.get("sha", sha) == sha)
        if "ref" in source:
            _require(source["ref"] == _REF)
            seen.add("githubCommitRef")
    if link:
        _require(link["type"] == "github" and link["org"] == _OWNER and link["repo"] == _NAME)
        _require(link.get("productionBranch", _REF) == _REF)
        seen.update(("githubCommitRepo", "githubCommitOrg"))
    _require(seen == set(expected))
    return sha


def production() -> str:
    """Return the current production revision or fail closed without displaying metadata.

    Presence of fleet variable names does not prove their values, coordinator state
    or authorization to release. This is a point-in-time observation only.
    """
    try:
        team = os.environ["HANDOVER_TEAM"]
        project = os.environ["HANDOVER_PROJECT"]
        _require(re.fullmatch(r"team_[A-Za-z0-9]{1,128}", team))
        _require(re.fullmatch(r"prj_[A-Za-z0-9]{1,128}", project))
        current = _metadata(f"/v9/projects/{project}", team)
        _require(current["id"] == project and current["accountId"] == team
                 and current["name"] == _NAME)
        target = current["targets"]["production"]
        deployment_id = target["id"]
        _require(re.fullmatch(r"dpl_[A-Za-z0-9]{1,128}", deployment_id))
        deployment = _metadata(f"/v13/deployments/{deployment_id}", team)
        _require(deployment["id"] == deployment_id and deployment["projectId"] == project
                 and deployment["name"] == _NAME
                 and deployment["target"] == "production")
        sha = _verify_source(target, deployment, current.get("link"))
        states = (target.get("readyState", "READY"), deployment["readyState"])
        _require(all(state in ("READY", "QUEUED", "INITIALIZING", "BUILDING", "PENDING")
                     for state in states))
        aliases = deployment["alias"]
        _require(isinstance(aliases, list) and all(isinstance(a, str) for a in aliases))
        keys = deployment["env"]
        _require(isinstance(keys, list) and all(isinstance(k, str) for k in keys)
                 and _FLEET.issubset(keys))
        if states != ("READY", "READY") or not _ALIASES.issubset(aliases):
            raise DeploymentPending(sha)
        return sha
    except DeploymentPending:
        raise
    except (ValueError, LookupError, TypeError, AttributeError, OSError,
            subprocess.SubprocessError, RecursionError):
        # CLI errors and JSON failures can contain identifiers or sensitive content.
        pass
    raise ValueError(_ERROR)
