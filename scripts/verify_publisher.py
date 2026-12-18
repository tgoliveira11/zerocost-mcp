"""Linux validation only. No credential access, tag creation, login or publication."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from scripts.distribution_manifest import Evidence, check, digest, verified_tool


def main():
    version = json.loads(Path("package.json").read_text())["version"]
    tag = "v" + version
    manifest = Evidence(0, tag, "", "", "").data()
    with TemporaryDirectory() as tmp:
        record = Evidence(0, tag, "", "", digest(manifest))
        tool, candidate = verified_tool(record, Path(tmp))
        check(tool.is_file() and candidate.read_bytes() == manifest)
    print("Signed Linux publisher and generated manifest validated", version)


if __name__ == "__main__":
    main()
