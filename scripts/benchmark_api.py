"""Measure warm loopback request latency for the native CLIP/FAISS API."""
import json
import os
import pathlib
import statistics
import sys
import tempfile
import threading
import time
import urllib.request

ROOT=pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
os.environ["METRO_ENGINE"]="clip"
os.environ.setdefault("HF_HUB_OFFLINE","1")

def summarize(samples):
    ordered=sorted(samples)
    percentile=ordered[max(0, int(.95*len(ordered)+.999)-1)]
    return {"requests":len(samples),"median_ms":round(statistics.median(samples),2),"p95_ms":round(percentile,2)}


def main():
    with tempfile.TemporaryDirectory() as temp:
        os.environ["METRO_DB"]=str(pathlib.Path(temp)/"test.db")
        import server
        server.init()
        http=server.ThreadingHTTPServer(("127.0.0.1",0),server.Handler)
        threading.Thread(target=http.serve_forever,daemon=True).start()
        url=f"http://127.0.0.1:{http.server_port}/api/search"
        catalog=json.loads((ROOT/"data"/"demo-catalog.json").read_text(encoding="utf-8"))
        texts=["a touchscreen smartphone","a school backpack","a folding rain umbrella","a water bottle","a portable laptop","a small handbag"]
        test_photos=[item["photo"] for item in catalog]
        def request(data):
            encoded=json.dumps(data).encode()
            req=urllib.request.Request(url,data=encoded,headers={"Content-Type":"application/json"})
            start=time.perf_counter()
            with urllib.request.urlopen(req,timeout=30) as response:
                result=json.load(response)
            return result,(time.perf_counter()-start)*1000
        try:
            # Warm model and the SQLite embedding cache before timing.
            request({"query":texts[0],"limit":5})
            request({"photo":test_photos[0],"limit":5})
            text_ms=[request({"query":texts[i%len(texts)],"limit":5})[1] for i in range(30)]
            image_ms=[request({"photo":test_photos[i%len(test_photos)],"limit":5})[1] for i in range(18)]
            report={"protocol":"Warm local HTTP API; 12 seeded records, six licensed photo fixtures, result limit 5. Includes JSON encoding/decoding, SQLite reads, CLIP inference, filtered FAISS ranking and result serialization; excludes startup/model download. Sequential loopback requests.",
                "text_search":summarize(text_ms),"photo_search":summarize(image_ms)}
            (ROOT/"docs"/"api-benchmark.json").write_text(json.dumps(report,indent=2),encoding="utf-8")
            print(json.dumps(report,indent=2),flush=True)
        finally:
            http.shutdown();http.server_close()


if __name__=="__main__":
    main()
