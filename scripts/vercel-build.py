"""Build the production demo and check routing and CSP against the isolated bundle."""
import json
import os
import re
import time
from pathlib import Path
import shutil
import subprocess
import sys
from release_evidence import authorize_build

version = json.loads(Path("package.json").read_text())["version"]
authorize_build(os.environ, version, sys.argv[1:])
if "--production" in sys.argv:
    mode = os.environ.get("ZEROCOST_PEER_POLICY")
    witness = os.environ.get("ZEROCOST_PEER_WITNESS")
    if mode not in (None, "direct-vercel-v1"):
        raise SystemExit("Invalid peer configuration")
    if witness is not None and (not mode or not re.fullmatch(r"[0-9]{13}:[a-f0-9]{64}", witness)
                                or int(witness[:13]) > time.time()*1000 + 3600000):
        raise SystemExit("Invalid observation window")
stage = Path(subprocess.check_output(
    [sys.executable, "scripts/stage-demo.py"], text=True).splitlines()[-1])
config = json.loads((stage / "vercel.json").read_text())
config.update(buildCommand="python3 scripts/vercel-build.py --production", outputDirectory="public",
              installCommand="npm ci --include=dev --ignore-scripts --no-fund --no-audit",
              git={"deploymentEnabled": {"**": False, "vercel-production": True}})
config["functions"]["api/index.js"].update(
    includeFiles="data/{references,references-previous,admissions,source-queue}.json",
    excludeFiles="{private-evidence/**,data/synthetic-*.json,data/candidates.json,dist/repo-local.js}")
if sys.argv[1:] == ["--config"]:
    Path("vercel.json").write_text(json.dumps(config, indent=2) + "\n")
elif config != json.loads(Path("vercel.json").read_text()):
    raise SystemExit("Regenerate routing and CSP with python3 scripts/vercel-build.py --config")
if Path("api/index.js").read_bytes() != (stage / "api/index.js").read_bytes():
    raise SystemExit("Public adapter drift")
if sys.argv[1:] in ([], ["--production"]):
    shutil.copytree(stage / "public", "public")
if sys.argv[1:] == ["--production"]:
    from build_pin import pin_production
    try:
        pin_production(os.environ, version, Path.cwd(), stage)
    except Exception:
        raise SystemExit("Cannot verify production release admission") from None
