"""Production guards use fixtures only, including simulated outages."""
from unittest import TestCase
from unittest.mock import patch
from scripts import release_evidence as gate

SHA = "a" * 40
ENV = dict(VERCEL="1", VERCEL_ENV="production", VERCEL_GIT_COMMIT_REF="vercel-production",
           VERCEL_GIT_COMMIT_SHA=SHA)


class ReleaseEvidence(TestCase):
    def setUp(self):
        self.client = self.enterContext(patch.object(gate,"HTTPSConnection"))
        self.read = self.enterContext(patch.object(gate,"public_json"))
        self.version="1.2.3-rc.1"
        tag="v"+self.version
        self.release=dict(name=tag,tag_name=tag,draft=False,published_at="2026-12-17T10:00Z",
                          prerelease=True, author={"login":"github-actions[bot]"},target_commitish=SHA,
                          body="fixture\nPublished commit "+SHA,assets=[
                            dict(name=n,state="uploaded",size=10,digest="sha256:"+"b"*64)
                            for n in ("SHA256SUMS","zerocost-mcp-1.2.3-rc.1.tgz")])
        self.ref=dict(ref="refs/tags/"+tag,object=dict(type="commit",sha=SHA))
        self.read.side_effect=lambda path: {"releases/tags/"+tag:self.release,"git/ref/tags/"+tag:self.ref}[path]

    def test_publication_required(self):
        gate.authorize_build(ENV,self.version,["--production"])
        self.assertEqual(self.read.call_count,2)
        for obj,key,bad in [(self.release,"draft",True),(self.release,"tag_name","v0.0.1"),
                            (self.release,"prerelease",False),(self.release,"published_at",None),
                            (self.release,"target_commitish","main"),(self.release,"assets",[]),
                            (self.release["assets"][0],"digest",None),(self.release["author"],"login","other"),
                            (self.ref["object"],"type","tag"),(self.ref["object"],"sha","b"*40)]:
            with self.subTest(key=key), patch.dict(obj,{key:bad}), self.assertRaises(SystemExit):
                gate.authorize_build(ENV,self.version,["--production"])
        with self.assertRaises(SystemExit):
            gate.authorize_build(dict(ENV,VERCEL_GIT_COMMIT_SHA="c"*40),self.version,["--production"])

    def test_absence_and_errors_fail_closed(self):
        for error in (TimeoutError(),ValueError(),KeyError()):
            self.read.side_effect=error
            with self.assertRaises(SystemExit):
                gate.authorize_build(ENV,self.version,["--production"])

    def test_non_production_and_offline_never_fetch(self):
        gate.authorize_build({},self.version,[])
        gate.authorize_build({},self.version,["--check"])
        for env,args in [({},["--production"]),(ENV,["--check"]),(ENV,[])]:
            with self.assertRaises(SystemExit):
                gate.authorize_build(env,self.version,args)
        for values in ({"VERCEL_ENV":"preview"},{"VERCEL_GIT_COMMIT_REF":"main"},
                       {"VERCEL_GIT_COMMIT_REF":"feature"},{"VERCEL_GIT_COMMIT_SHA":""}):
            with self.assertRaises(SystemExit):
                gate.authorize_build(dict(ENV,**values),self.version,["--production"])
        with self.assertRaises(SystemExit):
            gate.authorize_build(ENV,"../../other",["--production"])
        self.read.assert_not_called()
        self.client.assert_not_called()


class Transport(TestCase):
    @patch.object(gate,"HTTPSConnection")
    def test_bounded_credential_free_read(self, client):
        connection=client.return_value
        response=connection.getresponse.return_value
        for status in [301,403,404,429,503]:
            response.status=status
            with self.assertRaises(ValueError):
                gate.public_json("releases/tags/v1.2.3")
        response.status=200
        response.read.return_value=b" "*gate.MAX_BYTES+b"x"
        with self.assertRaises(ValueError):
            gate.public_json("releases/tags/v1.2.3")
        response.read.return_value=b"{}"
        self.assertEqual(gate.public_json("releases/tags/v1.2.3"),{})
        client.assert_called_with("api.github.com",timeout=5)
        self.assertEqual(connection.request.call_args.args,("GET","/repos/tgoliveira11/zerocost-mcp/releases/tags/v1.2.3"))
        self.assertEqual(set(connection.request.call_args.kwargs["headers"]),{"Accept","User-Agent"})
        response.read.assert_called_with(gate.MAX_BYTES+1)
        self.assertEqual(connection.close.call_count,7)
