import datetime
import json
import os
import pathlib
import sys
import tempfile
import threading
import urllib.error
import urllib.request

sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]))
with tempfile.TemporaryDirectory() as tmp:
    os.environ["METRO_DB"]=str(pathlib.Path(tmp)/"test.db")
    os.environ["METRO_ENGINE"]="offline"
    import server
    server.init()
    http=server.ThreadingHTTPServer(("127.0.0.1",0),server.Handler)
    threading.Thread(target=http.serve_forever,daemon=True).start()
    base=f"http://127.0.0.1:{http.server_port}"
    def call(path,data=None,token=""):
        req=urllib.request.Request(base+path,data=json.dumps(data).encode() if data is not None else None,headers={"Content-Type":"application/json","Authorization":"Bearer "+token})
        try:
            with urllib.request.urlopen(req,timeout=5) as response:
                return response.status,json.load(response)
        except urllib.error.HTTPError as error:
            return error.code,json.load(error)
    try:
        today=datetime.date.today().isoformat()
        journey={"origin":"MG Road","destination":"Mahalakshmi","lost_date":today}
        plan=call("/api/journey",journey)[1]
        assert next(x for x in plan["path"] if x["station"]=="Majestic")["transfer"]
        status,initial=call("/api/state")
        assert status==200 and len(initial["items"])>=6
        report={"title":"Red travel bag","description":"red travel bag","category":"Bag","line":"Green","station":"Mahalakshmi","found":today}
        assert call("/api/items",report)[0]==401
        assert call("/api/watches",{"query":"red travel bag","journey":journey})[0]==200
        token=call("/api/login",{"username":"security.mahalakshmi","password":"Metro123"})[1]["token"]
        assert call("/api/items",{**report,"station":"Majestic"},token)[0]==403
        item=call("/api/items",report,token)[1]
        matches=call("/api/search",{"query":"red travel bag","journey":journey})[1]
        assert matches[0]["id"]==item["id"]
        assert call("/api/state")[1]["alerts"][0]["item_id"]==item["id"]
        call("/api/claims",{"item_id":item["id"],"name":"Demo","contact":"demo","proof":"red handle"})
        assert call("/api/state")[1]["claims"]==[]
        claim=call("/api/state",token=token)[1]["claims"][0]
        assert call("/api/claims/review",{"id":claim["id"],"decision":"Approved"},token)[0]==200
        assert next(i for i in call("/api/state")[1]["items"] if i["id"]==item["id"])["status"]=="Claimed"
        print("PASS: route, authentication, permissions, registration, alerts, claims, search.")
    finally:
        http.shutdown()
        http.server_close()
