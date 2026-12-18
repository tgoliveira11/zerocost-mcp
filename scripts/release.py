"""Plan a release from Git history, then verify the reviewed snapshot before publication."""
import hashlib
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


PRODUCTION = "vercel-production"
INITIAL = "ae666febede43a560b0be477458951b8d3b224fd"


def published():
    pages = json.loads(run("gh", "api", "--paginate", "--slurp", f"repos/{REPO}/releases?per_page=100"))
    rows = sorted((r for page in pages for r in page if r["draft"] is False),
                  key=lambda r: (r["published_at"], r["id"]), reverse=True)
    require(all(r["published_at"] for r in rows), "Incomplete publication history")
    require(len({r["tag_name"] for r in rows}) == len(rows), "Duplicate release tag")
    return rows


def released_commit(rows):
    if not rows:
        return BASE
    tag = rows[0]["tag_name"]
    require(re.fullmatch("v" + VERSION, tag), "Unexpected latest release tag")
    sha = run("git", "rev-parse", f"refs/tags/{tag}^{{commit}}")
    require("v" + json.loads(read(sha, FILES[0]))["version"] == tag, "Release version mismatch")
    return sha


def reference(path):
    ref = json.loads(run("gh", "api", f"repos/{REPO}/git/ref/{path}"))
    require(ref["ref"] == "refs/" + path and ref["object"]["type"] == "commit",
            "Expected exact lightweight Git reference")
    sha = ref["object"]["sha"]
    require(re.fullmatch("[a-f0-9]{40}", sha), "Invalid Git reference")
    return sha


def tested_assets(version):
    folder = Path("release-artifacts")
    package = folder / f"zerocost-mcp-{version}.tgz"
    manifest = folder / "SHA256SUMS"
    require(not folder.is_symlink() and all(p.is_file() and not p.is_symlink() and p.stat().st_size
            for p in (package, manifest)), "Missing tested package or checksum")
    digest = hashlib.sha256(package.read_bytes()).hexdigest()
    require(manifest.read_bytes() == f"{digest}  {package.name}\n".encode(), "Invalid tested checksum")
    return {p.name: ("sha256:" + hashlib.sha256(p.read_bytes()).hexdigest(), p.stat().st_size)
            for p in (package, manifest)}


def check_publication(head, tag, body, assets, prior):
    history = published()
    require(history and history[0]["tag_name"] == tag and
            [r["id"] for r in history[1:]] == [r["id"] for r in prior],
            "Release history changed")
    release = json.loads(run("gh", "api", f"repos/{REPO}/releases/tags/{tag}"))
    require(release["id"] == history[0]["id"] and release["draft"] is False and release["published_at"]
            and release["prerelease"] is ("-rc." in tag) and release["target_commitish"] == head
            and release["tag_name"] == release["name"] == tag
            and release["author"]["login"] == "github-actions[bot]"
            and release["body"].replace("\r\n", "\n").rstrip() == body.rstrip(),
            "Published release does not match dispatch")
    uploaded = release["assets"]
    require(len(uploaded) == len(assets) and {a["name"] for a in uploaded} == set(assets)
            and all(a["state"] == "uploaded" and (a.get("digest"), a["size"]) == assets[a["name"]]
                    for a in uploaded), "Published assets do not match tested files")
    require(reference("tags/" + tag) == head, "Release tag drift")
    if prior:
        require(reference("tags/" + prior[0]["tag_name"]) == released_commit(prior),
                "Prior release tag drift")
    return release


def synchronize(action, previous, head, version):
    if __package__:
        from .publish_handover import request
    else:
        from publish_handover import request
    request(action, previous, head, version)


def publish(head, prior, retry):
    last = released_commit(prior)
    version, notes = verify(last, head)
    tag = "v" + version
    body = notes + f"\nPublished commit {head}"
    assets = tested_assets(version)
    path = "heads/" + PRODUCTION
    before = reference(path)
    expected = last if prior else INITIAL
    require(before == expected or (retry and before == head), "Unexpected production baseline")
    run("git", "merge-base", "--is-ancestor", expected, head)
    if before != head:
        synchronize("preflight", expected, head, version)
    if not retry:
        require(not run("git", "tag", "--list", tag), "Release tag already exists")
        current(head)
        run("gh", "api", f"repos/{REPO}/git/refs", "-f", f"ref=refs/tags/{tag}", "-f", f"sha={head}")
        print(run("gh", "release", "create", tag, "--verify-tag", "--target", head, "--title", tag,
                  "--notes", body, *(["--prerelease"] if "-rc." in version else []),
                  *(str(Path("release-artifacts") / name) for name in assets)))
    row = check_publication(head, tag, body, assets, prior)
    current(head)
    require(reference(path) == before, "Production advanced during verification")
    if before == head:
        print("Published release already promoted.")
        return
    binding = None
    if os.environ.get("ZC_PROMOTION_OUTPUT") == "1":
        sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
        from scripts.distribution_gate import cleared, marker
        if cleared(os.environ):
            binding = marker(row, head, Path("release-artifacts"), os.environ)
    synchronize("stage", expected, head, version)
    current(head)
    require(reference(path) == before, "Production changed while staging")
    # The Git API checks ancestry again at write time. Never create or force a production ref.
    result = json.loads(run("gh", "api", "--method", "PATCH", f"repos/{REPO}/git/refs/{path}",
                            "-f", f"sha={head}", "-F", "force=false"))
    require(result["ref"] == "refs/" + path and result["object"]["sha"] == head
            and reference(path) == head, "Production ref update unconfirmed")
    print("Production ref confirmed at " + head)
    if os.environ.get("ZC_PROMOTION_OUTPUT") == "1":
        with open(os.environ["GITHUB_OUTPUT"], "a") as out:
            print("promoted=" + head, file=out)
            if binding:
                print("binding=" + binding, file=out)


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
    history = published()
    last = released_commit(history)
    if mode == "publish" and history and last == head:
        publish(head, history[1:], retry=True)
        return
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
                  "--title", title, "--body", notes + "\nMerge this exact diff before using the owner-local publisher in docs/engineering/RELEASE-HANDOVER.md."))
    else:
        publish(head, history, retry=False)


if __name__ == "__main__":
    main(sys.argv[1])
