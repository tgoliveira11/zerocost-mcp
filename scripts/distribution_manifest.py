"""Build remote metadata only from verified GitHub release assets."""
import hashlib
import json
import os
import re
import subprocess
from dataclasses import dataclass
from pathlib import Path

from scripts.distribution_publisher import publisher

REPO = "tgoliveira11/zerocost-mcp"
NAME = "io.github.tgoliveira11/zerocost-mcp"
ENDPOINT = "https://zerocost.tgoliveira11.tech/mcp"
SCHEMA = "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json"
TEMPLATE = Path(__file__).resolve().parents[1] / "docs/distribution/server.json"
HISTORICAL = "401fd9efd081d5ae499c341df1e5e1171dd37ccd6325f11dd3bff5931a37f242"
NUMBER = r"(?:0|[1-9][0-9]*)"
TAG = re.compile(rf"v{NUMBER}\.{NUMBER}\.{NUMBER}(?:-rc\.{NUMBER})?")


def check(condition):
    if not condition:
        raise ValueError("Distribution evidence mismatch")


def digest(data):
    return hashlib.sha256(data).hexdigest()


@dataclass(frozen=True)
class Evidence:
    release_id: int
    tag: str
    sha: str
    archive: str
    manifest: str

    @property
    def version(self):
        return self.tag[1:]

    def data(self):
        check(TAG.fullmatch(self.tag) and len(self.tag) <= 129)
        raw = TEMPLATE.read_bytes()
        check(digest(raw) == HISTORICAL)
        value = json.loads(raw)
        check(value["$schema"] == SCHEMA and value["name"] == NAME
              and value["repository"] == {"source": "github", "url": f"https://github.com/{REPO}"}
              and value["remotes"] == [{"type": "streamable-http", "url": ENDPOINT}]
              and "packages" not in value)
        value["version"] = self.version
        return (json.dumps(value, indent=2) + "\n").encode()

    def write(self, directory):
        data = self.data()
        check(digest(data) == self.manifest)
        path = directory / "server.json"
        with path.open("xb") as output:
            output.write(data)
        return path


def verify(row, head, tag_sha, archive, sums):
    tag = row["tag_name"]
    check(TAG.fullmatch(tag) and row["name"] == tag and row["draft"] is False
          and row["prerelease"] is ("-rc." in tag) and row["published_at"]
          and row["author"]["login"] == "github-actions[bot]" and row["author"]["id"] == 41898282
          and re.fullmatch("[a-f0-9]{40}", head) and row["target_commitish"] == tag_sha == head
          and row["body"].rstrip().endswith("\nPublished commit " + head)
          and type(row["id"]) is int and row["id"] > 0)
    name = f"zerocost-mcp-{tag[1:]}.tgz"
    sha = digest(archive)
    check(archive and sums == f"{sha}  {name}\n".encode())
    assets = {a["name"]: a for a in row["assets"]}
    check(len(row["assets"]) == 2 and set(assets) == {name, "SHA256SUMS"})
    for filename, content in [(name, archive), ("SHA256SUMS", sums)]:
        a = assets[filename]
        check(a["state"] == "uploaded" and a["size"] == len(content)
              and a["digest"] == "sha256:" + digest(content))
    record = Evidence(row["id"], tag, head, sha, "")
    return Evidence(record.release_id, tag, head, sha, digest(record.data()))


def verified_tool(record, directory):
    path = record.write(directory)
    tools = directory / "tools"
    tools.mkdir(mode=0o700)
    check(path.read_bytes() == record.data() and digest(path.read_bytes()) == record.manifest)
    binary = publisher(tools, path)
    check(path.read_bytes() == record.data() and digest(path.read_bytes()) == record.manifest)
    return binary, path


def github(path, *args):
    check(os.environ.get("GH_HOST", "github.com") == "github.com")
    return subprocess.run(["gh", "api", "--hostname", "github.com", f"repos/{REPO}/{path}".rstrip("/"), *args],
                          capture_output=True, timeout=60, check=True).stdout


def reference(ref):
    value = json.loads(github("git/ref/" + ref))
    check(value["ref"] == "refs/" + ref and value["object"]["type"] == "commit")
    return value["object"]["sha"]


def current(head):
    check(re.fullmatch("[a-f0-9]{40}", head))
    check(reference("heads/main") == reference("heads/vercel-production") == head)
    pages = json.loads(github("releases?per_page=100", "--paginate", "--slurp"))
    releases = [r for page in pages for r in page if r["draft"] is False]
    row = max(releases, key=lambda r: (r["published_at"], r["id"]))
    tag = row["tag_name"]
    check(TAG.fullmatch(tag) and row["target_commitish"] == head)
    tag_sha = reference("tags/" + tag)
    check(tag_sha == head and len(row["assets"]) == 2)
    files = {}
    for a in row["assets"]:
        check(type(a["id"]) is int and a["id"] > 0 and 0 < a["size"] <= 32 * 1024 * 1024)
        files[a["name"]] = github(f"releases/assets/{a['id']}", "-H", "Accept: application/octet-stream")
    return verify(row, head, tag_sha, files[f"zerocost-mcp-{tag[1:]}.tgz"], files["SHA256SUMS"])
