#!/usr/bin/env python3
"""Local REL-06 evidence. Never installs, fixes, publishes or activates anything."""
import argparse
from collections import Counter
from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def run(*command):
    # Do not print subprocess diagnostics that might contain a finding.
    result = subprocess.run(command, cwd=ROOT, capture_output=True, timeout=120)
    require(result.returncode == 0, f"Check failed: {' '.join(command[:2])}")
    return result.stdout.decode()


def save(folder, name, value):
    with (folder / name).open("x") as out:
        json.dump(value, out, indent=2, sort_keys=True)
        out.write("\n")


def check_inventory(folder):
    lock = (ROOT / "package-lock.json").read_bytes()
    packages = json.loads(lock)["packages"]
    project = packages.pop("")
    manifest = json.loads((ROOT / "package.json").read_bytes())
    require(manifest.get("private") is True, "Publication hold missing")
    for field in ("name", "version", "dependencies", "devDependencies"):
        require(project[field] == manifest[field], "Manifest drift")
    for field in ("dependencies", "devDependencies"):
        for name, version in project[field].items():
            require(packages["node_modules/" + name]["version"] == version,
                    "Dependency must be pinned")
    inventory = []
    for path, item in sorted(packages.items()):
        require(item["resolved"].startswith("https://registry.npmjs.org/")
                and re.fullmatch(r"sha512-[A-Za-z0-9+/]{86}==", item["integrity"])
                and not item.get("hasInstallScript") and not item.get("link"),
                "Review dependency integrity, registry or lifecycle scripts")
        require(item.get("license") in {"MIT", "ISC", "Apache-2.0", "MIT OR Apache-2.0"},
                "Dependency license requires review")
        inventory.append(dict(name=path.split("node_modules/")[-1],
                              version=item["version"], license=item["license"]))
    save(folder, "licenses.json", inventory)
    sbom = json.loads(run("npm", "sbom", "--offline", "--ignore-scripts",
                          "--package-lock-only", "--sbom-format=cyclonedx"))

    def identities(rows):
        return {(row["name"], row["version"]) for row in rows}

    require(sbom["bomFormat"] == "CycloneDX"
            and identities(inventory) == identities(sbom["components"]),
            "SBOM coverage mismatch")
    save(folder, "sbom.cdx.json", sbom)
    return {"lock_sha256": sha256(lock).hexdigest(),
            "licenses": Counter(row["license"] for row in inventory),
            "components": len(sbom["components"])}


def check_code():
    result = json.loads(run("node_modules/.bin/biome", "lint", "--only=security",
                            "--error-on-warnings", "--reporter=json", "src", "scripts"))
    summary = result["summary"]
    require(not summary["skipped"] and not summary["diagnosticsNotPrinted"],
            "Incomplete security lint")
    # Accept only the public SHA-256 literals pinned to both synthetic fixtures.
    pins = {json.loads((ROOT / f"data/synthetic-{v}.json").read_bytes())["digest"]
            for v in ("0.1.0", "0.1.1")}
    lines = (ROOT / "src/catalog.ts").read_text().splitlines()
    for diagnostic in result["diagnostics"]:
        loc = diagnostic["location"]
        start, end = loc["start"], loc["end"]
        require(diagnostic["category"] == "lint/security/noSecrets"
                and loc["path"] == "src/catalog.ts"
                and start["line"] == end["line"]
                and lines[start["line"] - 1][start["column"] - 1:end["column"] - 1]
                in {json.dumps(pin) for pin in pins},
                "New static analysis finding requires review")
    run("gitleaks", "git", "--redact", "--log-opts=HEAD", ".")
    run("gitleaks", "git", "--redact", "--pre-commit", "--staged", ".")
    return {"security_lint_files": summary["unchanged"],
            "synthetic_pin_diagnostics": len(result["diagnostics"]),
            "gitleaks": "HEAD history and staged diff passed"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--audit", action="store_true",
                        help="Send package metadata to the public npm advisory service")
    args = parser.parse_args()
    tmp = ROOT / ".cache"
    tmp.mkdir(mode=0o700, exist_ok=True)
    require(not tmp.is_symlink() and tmp.is_dir(), "Unsafe evidence directory")
    run("git", "check-ignore", ".cache/hardening-check")
    folder = Path(tempfile.mkdtemp(prefix="hardening-", dir=tmp))
    report = {"head": run("git", "rev-parse", "HEAD").strip(),
              "dirty": bool(run("git", "status", "--porcelain")),
              "utc": datetime.now(timezone.utc).isoformat(),
              "release": "HOLD", "npm_audit": "not run"}
    report.update(check_inventory(folder))
    report.update(check_code())
    run("node", "--test", "test/snapshot.test.ts", "test/qa.test.ts",
        "test/release.test.ts")
    run("node", "--test", "--test-name-pattern=immutable versions", "test/staging.test.ts")
    run("node", "--test", "test/equivalence.test.ts")
    report["loopback"] = "local contract and dynamic security fixtures passed"
    report["rollback"] = "offline fixture checks passed"
    if args.audit:
        audit = json.loads(run("npm", "audit", "--package-lock-only", "--ignore-scripts",
                               "--registry=https://registry.npmjs.org", "--json"))
        counts = audit["metadata"]["vulnerabilities"]
        require(counts["total"] == 0, "Review npm advisories")
        report["npm_audit"] = counts
    save(folder, "report.json", report)
    print(folder.relative_to(ROOT))
    print(json.dumps(report, sort_keys=True))


if __name__ == "__main__":
    main()
