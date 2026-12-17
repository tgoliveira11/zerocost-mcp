"""Build twice from an explicit manifest, then install and exercise the local CLI."""
from pathlib import Path
import hashlib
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
    (clean / "package.json").write_text('{"private":true}')
    run(clean, "npm", "install", "--offline", "--ignore-scripts", "--no-fund", "--no-audit", str(a))
    cli = "node_modules/.bin/zerocost"
    status = json.loads(run(clean, cli, "snapshot", "verify", "--offline"))
    if not status["synthetic"]:
        raise ValueError("Unexpected catalog")
    sample = str(ROOT / "examples/workload.json")
    actual = run(clean, cli, "validate", "--input", sample, "--offline", code=2)
    if actual != run(ROOT, "node", "src/cli.ts", "validate", "--input", sample, code=2):
        raise ValueError("Installed CLI mismatch")
    print(hashlib.sha256(a.read_bytes()).hexdigest(), a.name)
