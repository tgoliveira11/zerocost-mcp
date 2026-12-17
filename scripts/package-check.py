"""Build twice from an explicit manifest, then install and exercise the local CLI."""
from pathlib import Path
import sys
import hashlib
import base64
import json
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
def run(cwd, *args, code=0):
    p = subprocess.run(args, cwd=cwd, stdout=subprocess.PIPE, check=False, timeout=90)
    if p.returncode != code:
        raise RuntimeError((args[0], p.returncode, code))
    return p.stdout

def pack(target):
    target.mkdir()
    for f in ("package.json", "tsconfig.json", "tsconfig.build.json", "README.md", "NOTICE", "LICENSE", "CHANGELOG.md"):
        shutil.copyfile(ROOT / f, target / f)
    for folder in ("src", "examples", "contracts", "data"):
        for name in run(ROOT, "git", "ls-files", folder).decode().splitlines():
            if (ROOT / name).is_symlink():
                raise ValueError("Symlink in release")
            (target / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / name, target / name)
    (target / "node_modules").symlink_to(ROOT / "node_modules", target_is_directory=True)
    run(target, "npm", "run", "build")
    desc, = json.loads(run(target, "npm", "pack", "--offline", "--ignore-scripts", "--json"))
    artifact = target / desc["filename"]
    files = {row["path"] for row in desc["files"]}
    if "dist/cli.js" not in files or any(f.startswith(("src/", "private", "data/candidates", "node_modules/")) for f in files):
        raise ValueError("Invalid package contents")
    return artifact

with tempfile.TemporaryDirectory() as work:
    base = Path(work)
    a, b = pack(base / "one"), pack(base / "two")
    if a.read_bytes() != b.read_bytes():
        raise ValueError("Non-reproducible package")
    clean = base / "consumer"
    clean.mkdir()
    # Transplant the reviewed production dependency graph for a cold CI runner.
    # npm ci populates the tarball cache without needing registry metadata later.
    spec = "file:../one/" + a.name
    consumer = {"private": True, "dependencies": {"zerocost-mcp": spec}}
    (clean / "package.json").write_text(json.dumps(consumer))
    locked = json.loads((ROOT / "package-lock.json").read_text())["packages"]
    packages = {k: v for k, v in locked.items() if k and not v.get("dev")}
    packages[""] = consumer
    packages["node_modules/zerocost-mcp"] = {
        **{k: locked[""][k] for k in ("version", "dependencies", "bin", "engines")},
        "resolved": spec,
        "integrity": "sha512-" + base64.b64encode(hashlib.sha512(a.read_bytes()).digest()).decode(),
    }
    (clean / "package-lock.json").write_text(json.dumps({"lockfileVersion": 3, "packages": packages}))
    run(clean, "npm", "ci", "--offline", "--ignore-scripts", "--no-fund", "--no-audit")
    cli = "node_modules/.bin/zerocost"
    status = json.loads(run(clean, cli, "snapshot", "verify", "--offline"))
    if not status["synthetic"]:
        raise ValueError("Unexpected catalog")
    sample = str(ROOT / "examples/workload.json")
    actual = run(clean, cli, "validate", "--input", sample, "--offline", code=2)
    if actual != run(ROOT, "node", "src/cli.ts", "validate", "--input", sample, code=2):
        raise ValueError("Installed CLI mismatch")
    print(hashlib.sha256(a.read_bytes()).hexdigest(), a.name)
    if sys.argv[1:]:
        if sys.argv[1:] != ["--export"]:
            raise ValueError("Expected --export")
        output = ROOT / "release-artifacts"
        output.mkdir()
        shutil.copyfile(a, output / a.name)
        (output / "SHA256SUMS").write_text(f"{hashlib.sha256(a.read_bytes()).hexdigest()}  {a.name}\n")
