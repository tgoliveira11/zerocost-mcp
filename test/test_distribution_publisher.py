"""Offline ZC-255 fixtures. No connection, verifier or publisher is executed."""
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import subprocess
import tarfile
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import Mock, patch

from scripts import distribution_publisher as p


def archive(*names):
    stream = BytesIO()
    with tarfile.open(fileobj=stream, mode="w:gz") as out:
        for name in names:
            entry = tarfile.TarInfo(name)
            if name == "link":
                entry.name = "mcp-publisher"
                entry.type = tarfile.SYMTYPE
                entry.linkname = "/private"
            else:
                entry.size = 4
            out.addfile(entry, BytesIO(b"mock"))
    return stream.getvalue()


class Publisher(TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory())).resolve()
        self.folder = self.root / "tools"
        self.folder.mkdir(mode=0o700)
        self.source = self.root / "manifest.json"
        self.source.write_bytes(b'{"synthetic":true}')
        self.http = self.enterContext(patch.object(p, "HTTPSConnection"))
        self.run = self.enterContext(patch.object(p.subprocess, "run"))
        self.enterContext(patch.object(p.platform, "system", return_value="Linux"))
        self.enterContext(patch.object(p.platform, "machine", return_value="x86_64"))
        self.enterContext(patch.object(p, "_verifier", return_value="/trusted/cosign"))

    def load(self, data):
        connections = [Mock(), Mock()]
        for connection, value in zip(connections, (data, b"bundle")):
            response = connection.getresponse.return_value
            response.status = 200
            response.read.return_value = value
        self.http.side_effect = connections
        return connections

    def rejected(self):
        with self.assertRaises(ValueError) as err:
            p.publisher(self.folder, self.source)
        self.assertIsNone(err.exception.__context__)
        self.assertNotIn("CANARY", str(err.exception))
        self.assertEqual(list(self.folder.iterdir()), [])

    def test_verified_exact_linux_release_and_isolated_validation(self):
        self.assertEqual(p.DIGEST, "3d76bc8282264915d92b5a6ca4b9936f30ab4198224934252e1ca7938b10cde4")
        data = archive("LICENSE", "mcp-publisher")
        connections = self.load(data)
        calls = []

        def child(argv, **options):
            work = options["cwd"]
            for stream in ("stdout", "stderr", "stdin"):
                self.assertEqual(options[stream], subprocess.DEVNULL)
            self.assertEqual(set(options["env"]), {"HOME", "PATH", "TMPDIR"})
            self.assertTrue(options["check"])
            if not calls:
                self.assertFalse((work / "mcp-publisher").exists())
                self.assertEqual(argv[:2], ["/trusted/cosign", "verify-blob"])
                self.assertEqual(argv[argv.index("--certificate-identity")+1],
                                 "https://github.com/modelcontextprotocol/registry/.github/workflows/release.yml@refs/tags/v1.8.36")
                self.assertEqual(argv[argv.index("--certificate-oidc-issuer")+1],
                                 "https://token.actions.githubusercontent.com")
                self.assertEqual(Path(argv[argv.index("--bundle")+1]).read_bytes(), b"bundle")
                self.assertEqual(Path(argv[-1]).read_bytes(), data)
            else:
                self.assertEqual(argv, [str(work/"mcp-publisher"), "validate", "server.json"])
                self.assertEqual((work/"server.json").read_bytes(), self.source.read_bytes())
            calls.append(argv)

        self.run.side_effect = child
        with patch.object(p, "DIGEST", sha256(data).hexdigest()):
            result = p.publisher(self.folder, self.source)
        self.assertEqual(len(calls), 2)
        self.assertEqual(result.read_bytes(), b"mock")
        self.assertEqual(result.stat().st_mode & 0o777, 0o700)
        self.assertEqual(list(self.folder.iterdir()), [result])
        for connection, suffix in zip(connections, ("", ".sigstore.json")):
            self.assertEqual(connection.request.call_args.args,
                             ("GET", "/modelcontextprotocol/registry/releases/download/v1.8.36/mcp-publisher_linux_amd64.tar.gz" + suffix))

    def test_digest_signature_and_validator_fail_closed(self):
        data = archive("mcp-publisher")
        self.load(data)
        self.rejected()
        self.run.assert_not_called()
        with patch.object(p, "DIGEST", sha256(data).hexdigest()):
            for before in ([], [None]):
                self.load(data)
                self.run.reset_mock()
                self.run.side_effect = before + [RuntimeError("CANARY")]
                self.rejected()
                self.assertEqual(self.run.call_count, len(before)+1)

    def test_no_archive_path_extraction(self):
        for names in (("link",), ("README",), ("../mcp-publisher",),
                      ("mcp-publisher", "mcp-publisher")):
            data = archive(*names)
            self.load(data)
            with patch.object(p, "DIGEST", sha256(data).hexdigest()):
                self.rejected()
        self.assertFalse((self.folder/"mcp-publisher").exists())

    def test_redirects_size_and_permissions(self):
        self.folder.chmod(0o755)
        self.rejected()
        self.http.assert_not_called()
        self.folder.chmod(0o700)
        response = self.http.return_value.getresponse.return_value
        response.status = 302
        response.getheader.return_value = "https://release-assets.githubusercontent.com.invalid/CANARY"
        self.rejected()
        self.assertEqual(self.http.call_count, 1)
        response.status = 200
        response.read.return_value = b"1234"
        with self.assertRaises(ValueError):
            p._fetch(p.ASSET, 3)
        self.run.assert_not_called()


class Bootstrap(TestCase):
    def setUp(self):
        self.work = Path(self.enterContext(TemporaryDirectory()))
        self.fetch = self.enterContext(patch.object(p, "_fetch", return_value=b"fixture"))
        self.run = self.enterContext(patch.object(p, "_run"))

    def test_bootstrap(self):
        self.assertRaises(ValueError, p._verifier, self.work)
        self.run.assert_not_called()
        with patch.object(p, "COSIGN_DIGEST", sha256(b"fixture").hexdigest()):
            self.run.side_effect = RuntimeError()
            self.assertRaises(RuntimeError, p._verifier, self.work)
            self.assertFalse((self.work/"cosign").stat().st_mode & 0o111)
            self.run.side_effect = None
            binary = Path(p._verifier(self.work))
            self.assertEqual(binary.stat().st_mode & 0o777, 0o700)
            self.assertEqual(self.run.call_args.args[0], ["/usr/bin/openssl", "dgst", "-sha256",
                             "-verify", "release.pub", "-signature", "release.sig", "cosign"])
            self.fetch.assert_called_with("cosign-linux-amd64", 140*p.MIB,
                                          "https://github.com/sigstore/cosign", "v3.0.5")

    def test_tamper_after_signature(self):
        with patch.object(p, "COSIGN_DIGEST", sha256(b"fixture").hexdigest()):
            self.run.side_effect = lambda args, work: (work/"cosign").write_bytes(b"changed")
            self.assertRaises(ValueError, p._verifier, self.work)
