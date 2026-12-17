"""Offline transport tests. No resolver or network calls leave the process."""
import http.client
import importlib.util
import io
from pathlib import Path
import ssl
import unittest
from unittest.mock import patch, Mock

spec = importlib.util.spec_from_file_location(
    "public_source", Path(__file__).resolve().parents[1] / "scripts/public_source.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
URL = "https://docs.example.org/pricing?plan=free"
PUBLIC = "8.8.8.8"


def addresses(*ips):
    return [(m.socket.AF_INET, m.socket.SOCK_STREAM, 6, "", (ip, 443)) for ip in ips]


class Reply(io.BytesIO):
    def __init__(self, status=200, body=b"<html>example</html>", **headers):
        super().__init__(body)
        self.status = status
        self.headers = http.client.HTTPMessage()
        headers.setdefault("Content-Type", "text/html; charset=UTF-8")
        for key, value in headers.items():
            self.headers.add_header(key, value)

    def getheader(self, key, default=None):
        return ", ".join(self.headers.get_all(key)) if key in self.headers else default


class PublicSource(unittest.TestCase):
    def setUp(self):
        self.resolve = self.enterContext(patch.object(m.socket, "getaddrinfo", return_value=addresses(PUBLIC)))
        self.socket = self.enterContext(patch.object(m.socket, "socket"))
        self.connection = self.enterContext(patch.object(m, "_PinnedHTTPS", wraps=None))
        self.conn = self.connection.return_value

    def test_exact_host_query_and_minimal_headers(self):
        self.conn.getresponse.return_value = Reply()
        self.assertEqual(m.read_page(URL), "<html>example</html>")
        self.assertEqual(self.connection.call_args.args[:2], ("docs.example.org", PUBLIC))
        self.assertEqual(self.conn.request.call_args.args, ("GET", "/pricing?plan=free"))
        self.assertEqual(set(self.conn.request.call_args.kwargs["headers"]),
                         {"User-Agent", "Accept", "Accept-Encoding", "Connection"})
        self.conn.close.assert_called_once()

    def test_reject_non_https_credentials_ports_and_ambiguous_hosts(self):
        for url in ["http://example.org", "https://example.org:443/",
                    "https://token@example.org", "https://127.0.0.1", "https://[::1]",
                    URL + "#fragment", URL + "\n", "https://docs.example.org\\@other.org"]:
            with self.subTest(url=url), self.assertRaises(ValueError):
                m.read_page(url)
        self.resolve.assert_not_called()

    def test_mixed_dns_and_redirect_rebinding(self):
        for ip in ["127.0.0.1", "10.0.0.1", "192.168.0.1", "169.254.169.254",
                   "0.0.0.0", "100.64.0.1", "192.0.2.1", "224.0.0.1", "255.255.255.255"]:
            self.resolve.return_value = addresses(PUBLIC, ip)
            with self.subTest(ip=ip), self.assertRaises(ValueError):
                m.read_page(URL)
        self.connection.assert_not_called()
        self.resolve.side_effect = [addresses(PUBLIC), addresses("127.0.0.1")]
        self.conn.getresponse.return_value = Reply(302, Location="/second")
        with self.assertRaises(ValueError):
            m.read_page(URL)
        self.assertEqual(self.conn.request.call_count, 1)

    def test_redirect_bounds_and_same_origin(self):
        for location in ("//another.example.org/path", "http://docs.example.org/", URL):
            self.conn.getresponse.return_value = Reply(301, Location=location)
            with self.assertRaises(ValueError):
                m.read_page(URL)
        self.conn.getresponse.side_effect = [Reply(307, Location="/a"), Reply(308, Location="/b"), Reply()]
        self.assertIn("example", m.read_page(URL))
        self.conn.getresponse.side_effect = [Reply(302, Location="/" + s) for s in "abc"]
        with self.assertRaises(ValueError):
            m.read_page(URL)

    def test_reject_untrusted_or_incomplete_content(self):
        for response in [
            Reply(403), Reply(429), Reply(503), Reply(body=b""), Reply(body=b"x" * (m.MAX_BYTES + 1)),
            Reply(**{"Content-Type": "text/plain"}), Reply(**{"Content-Encoding": "gzip"}),
            Reply(**{"Content-Length": "12"}), Reply(**{"Content-Length": str(m.MAX_BYTES + 1)}),
            Reply(**{"Content-Length": "20", "Transfer-Encoding": "chunked"}),
            Reply(body=b"\xff"),
        ]:
            self.conn.getresponse.return_value = response
            with self.assertRaises(ValueError):
                m.read_page(URL)
            self.assertTrue(response.closed)
        self.conn.getresponse.return_value = Reply(body=b"x" * m.MAX_BYTES)
        self.assertEqual(len(m.read_page(URL)), m.MAX_BYTES)

    def test_bounded_compressed_html(self):
        import gzip
        br = bytes.fromhex("8b09803c68746d6c3e6578616d706c653c2f68746d6c3e03")
        self.conn.getresponse.return_value = Reply(body=br, **{"Content-Encoding":"br"})
        self.assertEqual(m.read_page(URL), "<html>example</html>")
        for encoding, raw in [("br",br[:-1]),("gzip",gzip.compress(b"x"*(m.MAX_BYTES+1)))]:
            self.conn.getresponse.return_value = Reply(body=raw, **{"Content-Encoding":encoding})
            with self.assertRaises(ValueError):
                m.read_page(URL)

    def test_timeout_no_retry(self):
        self.conn.getresponse.side_effect = TimeoutError()
        with self.assertRaises(TimeoutError):
            m.read_page(URL)
        self.conn.close.assert_called_once()
        self.connection.assert_called_once()


class PinnedConnection(unittest.TestCase):
    def test_connect_only_to_pin_with_verified_hostname(self):
        conn = m._PinnedHTTPS("docs.example.org", PUBLIC, m.time.monotonic() + 10)
        self.assertEqual(conn._context.verify_mode, ssl.CERT_REQUIRED)
        self.assertTrue(conn._context.check_hostname)
        tls = Mock()
        conn._context = tls
        with patch.object(m.socket, "socket") as factory:
            sock = factory.return_value.__enter__.return_value
            sock.getpeername.return_value = (PUBLIC, 443)
            conn.connect()
            sock.connect.assert_called_once_with((PUBLIC, 443))
            tls.wrap_socket.assert_called_once_with(sock, server_hostname="docs.example.org")
            sock.getpeername.return_value = ("127.0.0.1", 443)
            with self.assertRaises(ValueError):
                conn.connect()
            self.assertEqual(tls.wrap_socket.call_count, 1)
