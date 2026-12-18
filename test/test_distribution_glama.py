import os
from types import SimpleNamespace
from test_distribution_registry import E
from unittest import TestCase
from unittest.mock import patch
from scripts import distribution_glama as g

VERSION = "1.9.0-rc.1"
PAGE = (f'<link rel="canonical" href="{g.URL}"><dt>URL</dt>'
        f'<dd><input readonly type="text" value="{g.ENDPOINT}"></dd>')
FIELD = f'<dt>Version</dt><dd>{VERSION}</dd>'


class Glama(TestCase):
    def setUp(self):
        self.production = self.enterContext(patch.object(g,"production_ready"))
        self.jobs = self.enterContext(patch.object(g,"github",return_value='{"jobs":[]}'))

    def test_listing(self):
        for html, status, version in [
            (PAGE, "VISIBLE", "UNVERIFIED"), (PAGE+FIELD, "VISIBLE", "VERIFIED"),
            (PAGE+FIELD.replace(VERSION,"1.8.0"), "STALE", "MISMATCH"),
            (PAGE+PAGE,"DUPLICATE","UNVERIFIED"), ("","UNAVAILABLE","UNVERIFIED"),
            (PAGE.replace(g.URL,"https://other.example"),"STALE","UNVERIFIED"),
            (PAGE.replace(g.ENDPOINT,"https://proxy.example")+f"<script>{g.ENDPOINT}</script>","STALE","UNVERIFIED"),
        ]:
            self.assertEqual(g.parse(html.encode(), VERSION),g.Observation(status,version))

    @patch.object(g, "HTTPSConnection")
    def test_one_request_only(self, conn):
        response = conn.return_value.getresponse.return_value
        for response.status, expected in [(404,"MISSING"), (302,"UNAVAILABLE"), (500,"UNAVAILABLE")]:
            conn.reset_mock()
            self.assertEqual(g.observe(VERSION).status, expected)
            conn.assert_called_once_with("glama.ai",timeout=8)
            conn.return_value.request.assert_called_once_with("GET",g.PATH,headers={"Accept":"text/html","Cache-Control":"no-cache"})

    @patch.dict(os.environ, {"ZC_DISTRIBUTION":"enabled-v1","ZC_DISTRIBUTION_POLICY":"approved-zero-increment-v1"}, clear=True)
    @patch.object(g.sys.stdin,"isatty",return_value=True)
    @patch.object(g.time,"monotonic",return_value=0)
    @patch.object(g.time,"sleep")
    @patch.object(g,"current",return_value=E)
    @patch.object(g,"inspect",return_value=SimpleNamespace(status="ACTIVE",latest="YES"))
    @patch.object(g,"observe")
    def test_bounded_wait(self, observe, inspect, current, sleep, *_):
        observe.side_effect = [g.Observation(x) for x in ("MISSING","STALE","UNAVAILABLE")]
        self.assertEqual(g.follow("sha").status,"UNAVAILABLE")
        self.assertEqual([c.args[0] for c in sleep.call_args_list],[0,3900,11700])
        observe.side_effect = [g.Observation("MISSING"),g.Observation("VISIBLE","VERIFIED")]
        self.assertEqual(g.follow("sha").version,"VERIFIED")
        self.production.side_effect = ValueError()
        self.assertRaises(ValueError,g.follow,"sha")
        inspect.return_value.status = "CONFLICT"
        self.assertRaises(ValueError,g.follow,"sha")
        self.assertEqual(observe.call_count,5)

    @patch.dict(os.environ, {"ZC_DISTRIBUTION":"enabled-v1","ZC_DISTRIBUTION_POLICY":"approved-zero-increment-v1"}, clear=True)
    @patch.object(g.sys.stdin,"isatty",return_value=True)
    @patch.object(g.time, "sleep")
    @patch.object(g, "follow")
    @patch("scripts.distribution_gate.runs")
    def test_watch_verified_job_only(self, runs, follow, sleep, *_):
        actor = {"id":46231393}
        job = dict(id=1,head_branch="main",event="workflow_dispatch",actor=actor,triggering_actor=actor,
                   head_sha="sha",html_url="url",status="completed",run_attempt=1,conclusion="success")
        runs.return_value = []
        self.assertRaises(TimeoutError, g.watch, "sha", "url")
        self.assertEqual(sleep.call_count,30)
        for key in ("head_sha","html_url","run_attempt","conclusion"):
            runs.return_value = [{**job,key:"wrong"}]
            self.assertRaises(ValueError,g.watch,"sha","url")
        follow.assert_not_called()
        runs.return_value = [job]
        g.watch("sha","url")
        follow.assert_called_once_with("sha",after_job=True)
        self.jobs.return_value = '{"jobs":[{"steps":[{"name":"Glama version verified","conclusion":"success"}]}]}'
        self.assertEqual(g.watch("sha","url").version,"VERIFIED")
        self.assertEqual(follow.call_count,1)

    def test_hidden_fields(self):
        for html in [PAGE + FIELD.replace("<dd>","<dd hidden>"), PAGE + "<template>"+FIELD+"</template>",
                     PAGE.replace("<input","<input hidden"), PAGE+FIELD.replace(VERSION,f"<script>{VERSION}</script>")]:
            self.assertEqual(g.parse(html.encode(),VERSION).version,"UNVERIFIED")
        self.assertRaises(ValueError,g.parse,PAGE.replace("<input",'<input value="proxy"').encode(),VERSION)
