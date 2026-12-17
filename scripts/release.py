"""Plan a release from Git history, then verify the reviewed snapshot before publication."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys

REPO = "tgoliveira11/zerocost-mcp"
BASE = "45a2ffb5e61f21f6721a9ca577162169aa64bb47"
FILES = ("package.json", "package-lock.json", "src/discovery.ts", "src/mcp.ts",
         "scripts/openapi.ts", "contracts/openapi-v1.json", "docs/architecture/INTERFACES.md")
LOG = "CHANGELOG.md"
HEADER = "# Changelog\n\n## Unreleased\n\n"
VERSION = r"(\d+)\.(\d+)\.(\d+)(?:-rc\.(\d+))?"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def branch(name):
    return bool(re.fullmatch(
        r"(?:feat|fix|docs|test|refactor|perf|chore|ci|codex|release)/[a-z0-9]+(?:-[a-z0-9]+)*", name))


def bump(old, changes):
    major, minor, patch, rc = re.fullmatch(VERSION, old).groups()
    major, minor, patch = map(int, (major, minor, patch))
    if "breaking" in changes:
        major, minor, patch = major + 1, 0, 0
    elif "feat" in changes:
        minor, patch = minor + 1, 0
    elif rc:
        return f"{major}.{minor}.{patch}-rc.{int(rc)+1}"
    else:
        patch += 1
    return f"{major}.{minor}.{patch}" + ("-rc.1" if rc else "")


def run(*args):
    return subprocess.check_output(args, text=True).strip()


def read(ref, path):
    return subprocess.check_output(["git", "show", f"{ref}:{path}"]).decode()


def previous():
    releases = json.loads(run("gh", "api", "--paginate", "--slurp", f"repos/{REPO}/releases?per_page=100"))
    published = [r for page in releases for r in page if not r["draft"]]
    if not published:
        return BASE
    tag = max(published, key=lambda r: r["published_at"])["tag_name"]
    require(re.fullmatch("v" + VERSION, tag), "Unexpected latest release tag")
    sha = run("git", "rev-parse", f"{tag}^{{commit}}")
    require("v" + json.loads(read(sha, FILES[0]))["version"] == tag, "Release version mismatch")
    return sha


def plan(last, head):
    run("git", "merge-base", "--is-ancestor", last, head)
    if run("git", "rev-parse", last + "^{tree}") == run("git", "rev-parse", head + "^{tree}"):
        return None
    old = json.loads(read(last, FILES[0]))["version"]
    require(re.fullmatch(VERSION, old), "Invalid package version")
    log = read(head, LOG)
    require(log.startswith(HEADER), "Expected one Unreleased section")
    notes, history = log[len(HEADER):].split("## ", 1)
    lines = notes.strip().splitlines()
    kinds = set()
    for line in lines:
        match = re.fullmatch(r"- (breaking|feat|fix|docs|test|refactor|perf|chore|ci): .+", line)
        require(match, "Use typed release notes")
        kinds.add(match[1])
    def catalog(ref):
        return {p["id"]: p for p in json.loads(read(ref, "data/references.json"))["plans"]}
    before, after = catalog(last), catalog(head)
    if before != after:
        added = len(after.keys() - before.keys())
        removed = len(before.keys() - after.keys())
        changed = sum(before[k] != after[k] for k in before.keys() & after.keys())
        kinds.add("feat" if added else "fix")
        lines.append(f"- Catalog plans added {added}, updated {changed}, removed {removed}.")
    require(lines, "Add a typed changelog entry before preparing a release")
    new = bump(old, kinds)
    files = {}
    for path in FILES:
        raw = read(head, path)
        require(old in raw, f"Version drift in {path}")
        if path == "package-lock.json":
            lock = json.loads(raw)
            require(lock["version"] == lock["packages"][""]["version"] == old, "Lockfile drift")
            lock["version"] = lock["packages"][""]["version"] = new
            files[path] = json.dumps(lock, indent=2, ensure_ascii=False) + "\n"
        else:
            files[path] = raw.replace(old, new)
    date = run("git", "show", "-s", "--format=%cs", head)
    url = f"https://github.com/{REPO}/compare/{last}...{head}"
    notes = "\n".join(lines) + f"\n\n[Compare source changes]({url})\n"
    files[LOG] = HEADER + f"## {new} · {date}\n\n{notes}\n## {history}"
    return new, files, notes


def current(head):
    require(run("gh", "api", f"repos/{REPO}/git/ref/heads/main", "--jq", ".object.sha") == head,
            "main advanced. Restart on main.")


def verify(last, head):
    source = run("git", "rev-parse", head + "^1")
    expected = plan(last, source)
    require(expected, "Missing release preparation")
    version, files, notes = expected
    changed = set(run("git", "diff", "--name-only", source, head).splitlines())
    require(changed == set(files) and all(read(head, p) == s for p, s in files.items()),
            "Expected only the generated release diff on top of main")
    return version, notes


def main(mode):
    if mode == "branch":
        require(branch(os.environ["GITHUB_HEAD_REF"]), "Invalid branch name. See CONTRIBUTING.md")
        return
    env = os.environ
    require(mode in ("prepare", "publish") and env["GITHUB_EVENT_NAME"] == "workflow_dispatch"
            and env["GITHUB_REPOSITORY"] == REPO and env["GITHUB_REF"] == "refs/heads/main"
            and env["GITHUB_ACTOR"] == env["GITHUB_TRIGGERING_ACTOR"] == "tgoliveira11",
            "Manual owner dispatch on main required")
    head = run("git", "rev-parse", "HEAD")
    require(head == env["GITHUB_SHA"] and not run("git", "status", "--porcelain", "--untracked-files=no"),
            "Expected clean dispatch checkout")
    current(head)
    last = previous()
    if run("git", "rev-parse", last + "^{tree}") == run("git", "rev-parse", head + "^{tree}"):
        print("No unpublished changes.")
        return
    if mode == "prepare":
        version, files, notes = plan(last, head)
        name = "release/v" + version.replace(".", "-") + "-" + head[:12]
        if run("gh", "pr", "list", "--head", name, "--json", "number") != "[]":
            print("Preparation already open.")
            return
        run("git", "switch", "-c", name)
        for path, content in files.items():
            require(not Path(path).is_symlink(), "Symlink in release metadata")
            Path(path).write_text(content)
        run("git", "add", "--", *files)
        title = f"chore: prepare v{version}"
        run("git", "-c", "user.name=github-actions[bot]", "-c",
            "user.email=41898282+github-actions[bot]@users.noreply.github.com", "commit", "-m", title)
        current(head)
        run("gh", "auth", "setup-git")
        run("git", "push", "origin", "HEAD:refs/heads/" + name)
        print(run("gh", "pr", "create", "--draft", "--base", "main", "--head", name,
                  "--title", title, "--body", notes + "\nMerge this exact diff before dispatching publish."))
    else:
        version, notes = verify(last, head)
        folder = Path("release-artifacts")
        asset = folder / f"zerocost-mcp-{version}.tgz"
        require(asset.is_file(), "Missing tested package")
        run("sh", "-c", "cd release-artifacts && sha256sum --check SHA256SUMS")
        require(not run("git", "tag", "--list", "v" + version), "Release tag already exists")
        current(head)
        run("gh", "api", f"repos/{REPO}/git/refs", "-f", f"ref=refs/tags/v{version}", "-f", f"sha={head}")
        print(run("gh", "release", "create", "v" + version, "--verify-tag", "--target", head, "--title", "v" + version,
                  "--notes", notes + f"\nPublished commit {head}", *(["--prerelease"] if "-rc." in version else []),
                  str(asset), str(folder / "SHA256SUMS")))


if __name__ == "__main__":
    main(sys.argv[1])
