"""Build the production demo and check routing and CSP against the isolated bundle."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

if os.getenv("VERCEL") and (os.getenv("VERCEL_GIT_COMMIT_REF") != "main"
                            or os.getenv("VERCEL_ENV") != "production"):
    raise SystemExit("Only production main is eligible")
stage = Path(subprocess.check_output(
    [sys.executable, "scripts/stage-demo.py"], text=True).splitlines()[-1])
config = json.loads((stage / "vercel.json").read_text())
config.update(buildCommand="python3 scripts/vercel-build.py", outputDirectory="public",
              installCommand="npm ci --include=dev --ignore-scripts --no-fund --no-audit",
              git={"deploymentEnabled": {"**": False, "main": True}})
config["functions"]["api/index.js"].update(
    includeFiles="data/{references,references-previous,admissions,source-queue}.json",
    excludeFiles="{private-evidence/**,data/synthetic-*.json,data/candidates.json,dist/repo-local.js}")
if sys.argv[1:] == ["--config"]:
    Path("vercel.json").write_text(json.dumps(config, indent=2) + "\n")
elif config != json.loads(Path("vercel.json").read_text()):
    raise SystemExit("Regenerate routing and CSP with python3 scripts/vercel-build.py --config")
if Path("api/index.js").read_bytes() != (stage / "api/index.js").read_bytes():
    raise SystemExit("Public adapter drift")
if len(sys.argv) == 1:
    shutil.copytree(stage / "public", "public")
