"""ZC-255. Verify the official Linux publisher before using its local validator."""
from hashlib import sha256
from http.client import HTTPSConnection
import os
from pathlib import Path, PurePosixPath
import platform
import shutil
import stat
import subprocess
import tarfile
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit

TAG = "v1.8.36"
ASSET = "mcp-publisher_linux_amd64.tar.gz"
# registry_1.8.36_checksums.txt, reviewed separately from the future download.
DIGEST = "3d76bc8282264915d92b5a6ca4b9936f30ab4198224934252e1ca7938b10cde4"
REPO = "https://github.com/modelcontextprotocol/registry"
IDENTITY = f"{REPO}/.github/workflows/release.yml@refs/tags/{TAG}"
ISSUER = "https://token.actions.githubusercontent.com"
MIB = 1024 * 1024


def _require(ok):
    if not ok:
        raise ValueError()


def _fetch(name, limit):
    # Do not forward credentials or accept arbitrary redirects from asset URLs.
    url = f"{REPO}/releases/download/{TAG}/{name}"
    for hop in range(2):
        parts = urlsplit(url)
        allowed = ("release-assets.githubusercontent.com", "objects.githubusercontent.com")
        _require(parts.scheme == "https" and not parts.fragment and
                 (parts.netloc in allowed if hop else parts.netloc == "github.com"))
        connection = HTTPSConnection(parts.netloc, timeout=20)
        try:
            target = parts.path + ("?" + parts.query if parts.query else "")
            connection.request("GET", target, headers={"User-Agent": "ZeroCost-MCP-Release/1.0"})
            response = connection.getresponse()
            if not hop and response.status in (301, 302, 303, 307, 308):
                url = response.getheader("Location")
                continue
            _require(response.status == 200)
            data = response.read(limit + 1)
            _require(0 < len(data) <= limit)
            return data
        finally:
            connection.close()
    raise ValueError()


def _binary(archive):
    # Never extract archive paths, permissions, symlinks or hard links.
    result = None
    with tarfile.open(archive, "r:gz") as tar:
        for index, member in enumerate(tar):
            path = PurePosixPath(member.name)
            _require(index < 128 and not path.is_absolute() and ".." not in path.parts
                     and (member.isdir() or member.isreg()) and member.size <= 128 * MIB)
            if path != PurePosixPath("mcp-publisher"):
                continue
            _require(result is None and member.isreg() and member.size > 0)
            with tar.extractfile(member) as stream:
                result = stream.read()
            _require(len(result) == member.size)
    _require(result is not None)
    return result


def _run(args, work):
    subprocess.run(args, cwd=work, check=True, timeout=60, stdin=subprocess.DEVNULL,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                   env={"HOME": str(work), "PATH": "/usr/bin:/bin", "TMPDIR": str(work)})


def publisher(folder: Path, manifest: Path) -> Path:
    """Validate an already pinned candidate. Never log in, publish or overwrite."""
    try:
        _require(platform.system() == "Linux" and platform.machine() == "x86_64")
        info = folder.lstat()
        _require(stat.S_ISDIR(info.st_mode) and info.st_uid == os.getuid()
                 and stat.S_IMODE(info.st_mode) == 0o700)
        source = manifest.lstat()
        _require(stat.S_ISREG(source.st_mode) and 0 < source.st_size <= MIB)
        original = manifest.read_bytes()
        final = folder.resolve() / "mcp-publisher"
        verifier = shutil.which("cosign")
        _require(verifier and Path(verifier).is_absolute() and not final.exists())
        with TemporaryDirectory(dir=final.parent) as tmp:
            work = Path(tmp)
            archive = work / ASSET
            bundle = work / (ASSET + ".sigstore.json")
            payload = _fetch(archive.name, 64 * MIB)
            _require(sha256(payload).hexdigest() == DIGEST)
            archive.write_bytes(payload)
            bundle.write_bytes(_fetch(bundle.name, MIB))
            _run([verifier, "verify-blob", "--bundle", str(bundle),
                  "--certificate-identity", IDENTITY, "--certificate-oidc-issuer", ISSUER,
                  str(archive)], work)
            _require(archive.read_bytes() == payload)
            binary = work / "mcp-publisher"
            binary.write_bytes(_binary(archive))
            binary.chmod(0o700)
            candidate = work / "server.json"
            candidate.write_bytes(original)
            _run([str(binary), "validate", "server.json"], work)
            _require(candidate.read_bytes() == manifest.read_bytes() == original)
            os.link(binary, final)
        return final
    except Exception:
        pass
    # Suppress signed URLs, validation messages, local paths and child diagnostics.
    raise ValueError("Publisher verification or manifest validation failed")
