"""Build a standalone Vercel demo directory. Never upload the repository root."""
import base64
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]
subprocess.run(["node","scripts/public-links.mjs"],cwd=root,check=True)
subprocess.run(["npm","run","build"],cwd=root,check=True)
(root/".cache").mkdir(exist_ok=True)
target=Path(tempfile.mkdtemp(prefix="public-demo-",dir=root/".cache"))

def copy(name, dest=None):
    origin=root/name
    if origin.is_symlink() or not origin.is_file() or not origin.resolve().is_relative_to(root):
        raise ValueError(name)
    out=target/(dest or name)
    out.parent.mkdir(exist_ok=True,parents=True)
    shutil.copyfile(origin,out)

def write(name,obj):
    (target/name).write_text(json.dumps(obj,indent=2)+"\n")

for name in "admission budgets concurrency providers provider-api coverage telemetry telemetry-policy validators hosted-metrics fleet billing-cycle catalog comparison deployment design discovery eligibility estimates field-evidence history http inspect math mcp rank release tools validation windows".split():
    copy("dist/"+name+".js")
for name in ("source-queue","admissions","references","references-previous"):
    copy("data/"+name+".json")
if json.loads((target/"data/admissions.json").read_text()):
    raise ValueError("Demo requires empty public grants")
copy("demo/api/index.js","api/index.js")
pages=("index","providers","status")
for page in pages:
    copy(f"demo/public/{page}.html",f"public/{page}.html")
copy("LICENSE","public/LICENSE.txt")
copy("NOTICE","public/NOTICE.txt")
api=json.loads((root/"contracts/openapi-v1.json").read_text())
api["servers"]=[{"url":"/"}]
api["info"]["title"]="ZeroCost MCP reference API"
write("public/openapi.json",api)
package=json.loads((root/"package.json").read_text())
manifest={k:package[k] for k in ["name","version","type","private","dependencies","license"]}
manifest["engines"]={"node":"26.x"}
write("package.json",manifest)
lock=json.loads((root/"package-lock.json").read_text())
lock["packages"][""]={k:v for k,v in manifest.items() if k not in ["type","private"]}
lock["packages"]={k:v for k,v in lock["packages"].items() if not v.get("dev")}
write("package-lock.json",lock)
html="\n".join((target/f"public/{page}.html").read_text() for page in pages)
def hashes(tag):
    contents=re.findall("<"+tag+r"(?:\s[^>]*)?>(.*?)</"+tag+">",html,re.S)
    return " ".join("'sha256-"+base64.b64encode(hashlib.sha256(t.encode()).digest()).decode()+"'" for t in contents)
csp="default-src 'none'; base-uri 'none'; frame-ancestors 'none'; connect-src 'self'; img-src 'self' data:; script-src "+hashes("script")+"; style-src "+hashes("style")
write("vercel.json",{
    "installCommand":"npm ci --ignore-scripts --no-fund --no-audit",
    "functions":{"api/index.js":{"includeFiles":"data/*.json","maxDuration":10}},
    "rewrites":[{"source":route,"destination":"/api/index"} for route in ["/mcp",*[path.replace("{id}",":id") for path in api["paths"]]]]+[{"source":"/"+page,"destination":"/"+page+".html"} for page in pages[1:]],
    "headers":[{"source":"/(.*)","headers":[{"key":k,"value":v} for k,v in {
        "Content-Security-Policy":csp,"X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex, nofollow"
    }.items()]}]})
print(target)
