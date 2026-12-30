"""Build an ESM Worker with embedded UI, shared route logic and dataset fixtures."""
import json
import os
import shutil
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
HOST=ROOT/"hosted"
PUBLIC=ROOT/"public"
html=(PUBLIC/"index.html").read_text(encoding="utf-8")
css=(PUBLIC/"styles.css").read_text(encoding="utf-8")
js=(PUBLIC/"app.js").read_text(encoding="utf-8")
html=html.replace("<main>","""<main><div class="hosted-banner"><strong>Live portfolio demo</strong> • Shared demo database. Use example data only; do not enter real contact details or upload private documents.</div>""")
html=html.replace('<div class="mode-tabs">','''<div class="hosted-ai"><label><input type="checkbox" id="hostedAi"> Enable CLIP semantic search</label><span id="aiStatus">Optional model downloads on first AI search. Basic search is ready immediately.</span></div><div class="mode-tabs">''')
css+="""
.hosted-banner{border:1px solid #dbe6dc;background:#fff;border-radius:9px;margin-bottom:16px;padding:12px 15px;font-size:12px;color:#53695b}
.hosted-banner strong{color:#176447}
.hosted-ai{display:flex;gap:12px;justify-content:space-between;align-items:center;flex-wrap:wrap;margin:0 0 15px;padding:10px 12px;background:#eaf5ed;border-radius:8px;color:#244d3a;font-size:13px}
.hosted-ai label{display:flex;align-items:center;gap:6px;font-weight:650}.hosted-ai span{font-size:11px;color:#526e5c}
"""
start=js.index("const api=async(path,data)=>")
end=js.index("function toast",start)
helpers=(ROOT/"cloud"/"client-ai.js").read_text(encoding="utf-8-sig")
js=js[:start]+helpers+"""
const api=async(path,data)=>{
 const headers={"Content-Type":"application/json","X-Metro-Client":hostedClient(),...(staffToken?{"Authorization":"Bearer "+staffToken}:{})};
 if(data!==undefined)data=await hostedEncode(path,data);
 const res=await fetch("/api/"+path,data===undefined?{headers}:{method:"POST",headers,body:JSON.stringify(data)});
 const body=await res.json();if(!res.ok)throw Error(body.error);return body;
};
"""+js[end:]
catalog=json.loads((ROOT/"data"/"demo-catalog.json").read_text(encoding="utf-8"))
assets={"index.html":html,"styles.css":css,"app.js":js}
bundle="const ASSETS="+json.dumps(assets,ensure_ascii=False,separators=(",",":"))+";\n"
bundle+="const DATASET_DEMO="+json.dumps(catalog,separators=(",",":"))+";\n"
bundle+=(ROOT/"journey.js").read_text(encoding="utf-8-sig")+"\n"+(ROOT/"cloud"/"worker.js").read_text(encoding="utf-8-sig")
for target in (HOST/"worker"/"index.js",HOST/"dist"/"server"/"index.js"):
    target.parent.mkdir(parents=True,exist_ok=True);target.write_text(bundle,encoding="utf-8")
manifest=HOST/".openai"/"hosting.json"
manifest.parent.mkdir(parents=True,exist_ok=True)
config=json.loads(manifest.read_text(encoding="utf-8-sig")) if manifest.exists() else {"project_id":os.environ.get("METRO_SITE_PROJECT_ID","local-demo")} 
config["d1"]="DB"
manifest.write_text(json.dumps(config,indent=2)+"\n",encoding="utf-8")
(HOST/"dist"/".openai").mkdir(parents=True,exist_ok=True)
shutil.copyfile(manifest,HOST/"dist"/".openai"/"hosting.json")
for directory in (HOST/"drizzle",HOST/"dist"/"drizzle"):
    directory.mkdir(parents=True,exist_ok=True)
    shutil.copyfile(ROOT/"cloud"/"drizzle"/"0000_schema.sql",directory/"0000_schema.sql")
print("Built hosted worker",len(bundle.encode("utf-8")),"bytes")
