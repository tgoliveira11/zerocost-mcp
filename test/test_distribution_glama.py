from unittest import TestCase
from unittest.mock import patch
from scripts import distribution_glama as g

VERSION = "1.9.0-rc.1"
PAGE = (f'<link rel="canonical" href="{g.URL}"><dt>URL</dt>'
        f'<dd><input readonly type="text" value="{g.ENDPOINT}"></dd>')
FIELD = f'<dt>Version</dt><dd>{VERSION}</dd>'


class Glama(TestCase):
    def test_listing(self):
        for html, status, version in [
            (PAGE, "VISIBLE", "UNVERIFIED"), (PAGE+FIELD, "VISIBLE", "VERIFIED"),
            (PAGE+FIELD.replace(VERSION,"1.8.0"), "STALE", "MISMATCH"),
            (PAGE+PAGE,"DUPLICATE","UNVERIFIED"), ("","UNAVAILABLE","UNVERIFIED"),
            (PAGE.replace(g.URL,"https://other.example"),"STALE","UNVERIFIED"),
            (PAGE.replace(g.ENDPOINT,"https://proxy.example")+f"<script>{g.ENDPOINT}</script>","STALE","UNVERIFIED"),
        ]:
            observation = g.parse(html.encode(), VERSION)
            self.assertEqual(observation, g.Observation(status, version))
            self.assertEqual(observation.accepted, status == "VISIBLE")

    @patch.object(g, "HTTPSConnection")
    def test_one_request_only(self, conn):
        response = conn.return_value.getresponse.return_value
        for response.status, expected in [(404,"MISSING"), (302,"UNAVAILABLE"), (500,"UNAVAILABLE")]:
            conn.reset_mock()
            self.assertEqual(g.observe(VERSION).status, expected)
            conn.assert_called_once_with("glama.ai",timeout=8)
            conn.return_value.request.assert_called_once_with("GET",g.PATH,headers={"Accept":"text/html","Cache-Control":"no-cache"})

    def test_hidden_fields(self):
        for html in [PAGE + FIELD.replace("<dd>","<dd hidden>"), PAGE + "<template>"+FIELD+"</template>",
                     PAGE.replace("<input","<input hidden"), PAGE+FIELD.replace(VERSION,f"<script>{VERSION}</script>")]:
            self.assertEqual(g.parse(html.encode(),VERSION).version,"UNVERIFIED")
        self.assertRaises(ValueError,g.parse,PAGE.replace("<input",'<input value="proxy"').encode(),VERSION)

    def test_visible_connector_does_not_prove_hidden_version(self):
        for fragment in [
            '<template>' + FIELD + '</template>',
            '<div aria-hidden="TRUE">' + FIELD + '</div>',
            FIELD.replace("<dd>", '<dd style="display: none">'),
            FIELD.replace(VERSION, '<input readonly type="HIDDEN" value="1.0.0">'),
            '<dt>Transport</dt><dd>Streamable HTTP · MCP 2025-11-25</dd>',
        ]:
            result = g.parse((PAGE + fragment).encode(), VERSION)
            self.assertTrue(result.accepted)
            self.assertEqual(result.version, "UNVERIFIED")
        for page in [PAGE.replace(g.URL, g.URL + "/"), PAGE.replace(g.ENDPOINT, "https://proxy.invalid"),
                     PAGE.replace("readonly", "hidden"), PAGE.replace(g.ENDPOINT, "")]:
            self.assertFalse(g.parse((page + FIELD).encode(), VERSION).accepted)

    @patch.object(g, "HTTPSConnection")
    def test_bounded_listing_read_and_no_follow_up(self, conn):
        response = conn.return_value.getresponse.return_value
        response.status = 200
        response.headers.get_content_type.return_value = "text/html"
        for payload, status in [(PAGE.encode(), "VISIBLE"), (b"x" * (g.LIMIT + 1), "UNAVAILABLE"),
                                (b"\xff", "UNAVAILABLE"), (TimeoutError(), "UNAVAILABLE")]:
            conn.reset_mock()
            response.read.side_effect = [payload]
            self.assertEqual(g.observe(VERSION).status, status)
            response.read.assert_called_once_with(g.LIMIT + 1)
            conn.return_value.request.assert_called_once_with(
                "GET", g.PATH, headers={"Accept":"text/html", "Cache-Control":"no-cache"})
            conn.return_value.close.assert_called_once()
