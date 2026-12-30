from __future__ import annotations

import json
import math
import os
import re
import sqlite3
import uuid
import secrets
import hmac
import time
from contextlib import contextmanager
from datetime import date, datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent
DB = Path(os.environ.get("METRO_DB", ROOT / "metro.db"))
from journey import STATIONS, journey_plan, journey_match
CATEGORIES = ["Bag", "Electronics", "Wallet", "Umbrella", "Bottle", "Other"]

ACCOUNTS = {
    "security": {"role": "security", "line": "Purple", "station": "MG Road", "password": os.environ.get("METRO_SECURITY_PASSWORD", "Metro123")},
    "security.green": {"role": "security", "line": "Green", "station": "Majestic", "password": os.environ.get("METRO_GREEN_PASSWORD", "Metro123")},
    "security.mahalakshmi": {"role": "security", "line": "Green", "station": "Mahalakshmi", "password": os.environ.get("METRO_MAHALAKSHMI_PASSWORD", "Metro123")},
    "admin": {"role": "admin", "password": os.environ.get("METRO_ADMIN_PASSWORD", "Admin123")},
}
SESSIONS = {}


def authorized_for(staff, item):
    return bool(staff and (staff["role"] == "admin" or
                (staff["line"] == item["line"] and staff["station"] == item["station"])))



def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


@contextmanager
def connect():
    db = sqlite3.connect(DB, timeout=15)
    db.row_factory = sqlite3.Row
    try:
        with db:
            yield db
    finally:
        db.close()


def init():
    with connect() as db:
        db.executescript("""
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS items (
          id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL,
          category TEXT NOT NULL, line TEXT NOT NULL, station TEXT NOT NULL,
          found TEXT NOT NULL, photo TEXT, visual TEXT, embedding TEXT,
          status TEXT NOT NULL DEFAULT 'Waiting', created TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS watches (
          id TEXT PRIMARY KEY, query TEXT NOT NULL, line TEXT, category TEXT,
          created TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1
        );
        CREATE TABLE IF NOT EXISTS alerts (
          id TEXT PRIMARY KEY, watch_id TEXT NOT NULL, item_id TEXT NOT NULL,
          score REAL NOT NULL, created TEXT NOT NULL, seen INTEGER NOT NULL DEFAULT 0,
          UNIQUE(watch_id,item_id)
        );
        CREATE TABLE IF NOT EXISTS claims (
          id TEXT PRIMARY KEY, item_id TEXT NOT NULL, name TEXT NOT NULL,
          contact TEXT NOT NULL, proof TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'Pending', created TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
        """)
        if "source" not in {row["name"] for row in db.execute("PRAGMA table_info(items)")}:
            db.execute("ALTER TABLE items ADD COLUMN source TEXT")
        if "journey" not in {row["name"] for row in db.execute("PRAGMA table_info(watches)")}:
            db.execute("ALTER TABLE watches ADD COLUMN journey TEXT")
        if not db.execute("SELECT 1 FROM settings WHERE key='seeded'").fetchone():
            samples = [
                ("Black backpack", "Black laptop bag with a red keychain and two zip compartments.", "Bag", "Purple", "MG Road"),
                ("Wireless earbuds", "White wireless earphones inside a small charging case.", "Electronics", "Green", "Majestic"),
                ("Navy umbrella", "Dark blue folding umbrella with a curved black handle.", "Umbrella", "Purple", "Cubbon Park"),
                ("Brown leather wallet", "Brown bifold wallet with a stitched edge.", "Wallet", "Green", "Jayanagar"),
                ("Steel water bottle", "Silver insulated bottle with a black screw cap.", "Bottle", "Yellow", "BTM Layout"),
                ("Grey laptop sleeve", "Grey padded laptop case with a front pocket.", "Bag", "Purple", "Whitefield"),
            ]
            for i, (title, desc, cat, line, station) in enumerate(samples, 101):
                db.execute("INSERT INTO items (id,title,description,category,line,station,found,photo,visual,embedding,status,created) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                           (f"MF-{i}", title, desc, cat, line, station, date.today().isoformat(),
                            None, None, None, "Waiting", now(),))
            db.execute("INSERT INTO settings VALUES ('seeded','yes')")
        dataset = ROOT / "data" / "demo-catalog.json"
        if dataset.exists():
            for item in json.loads(dataset.read_text(encoding="utf-8")):
                db.execute("INSERT OR IGNORE INTO items (id,title,description,category,line,station,found,photo,visual,embedding,status,created,source) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (item["id"],item["title"],item["description"],item["category"],item["line"],
                    item["station"],date.today().isoformat(),item["photo"],json.dumps(item["visual"]),
                    json.dumps(item["embedding"]),"Waiting",now(),json.dumps(item["source"])))


# The offline matcher uses normalized token-count vectors and color/luminance
# histograms supplied by the browser. CLIP provides cross-modal embeddings.
ALIASES = {"backpack":"bag", "rucksack":"bag", "earphones":"earbuds", "earphone":"earbuds",
           "mobile":"phone", "smartphone":"phone", "handset":"phone", "grey":"gray", "navy":"blue",
           "flask":"bottle", "laptopbag":"bag", "purse":"wallet", "keyring":"keychain"}
STOP = {"the", "a", "an", "my", "with", "and", "in", "of", "i", "lost", "looking", "for", "on", "at", "is"}


def tokens(text):
    return {ALIASES.get(word, word) for word in re.findall(r"[a-z0-9]+", text.lower()) if word not in STOP}


def cosine(a, b):
    if not a or not b or len(a) != len(b):
        return 0.0
    norm = math.sqrt(sum(x*x for x in a) * sum(y*y for y in b))
    return sum(x*y for x, y in zip(a,b)) / norm if norm else 0.0


from retrieval import ClipEngine

ENGINE = ClipEngine() if os.environ.get("METRO_ENGINE") == "clip" else None


def public_item(row):
    item = {key: row[key] for key in ("id","title","description","category","line","station","found","photo","status")}
    if row["source"]:
        item["source"] = json.loads(row["source"])
    return item


def item_score(query, visual, row):
    words = tokens(query)
    item_words = tokens(row["title"] + " " + row["description"] + " " + row["category"])
    lexical = len(words & item_words) / len(words) if words else 0
    stored_visual = json.loads(row["visual"]) if row["visual"] else None
    image_score = cosine(visual, stored_visual)
    if visual and words:
        return max(lexical, image_score * .75)
    return image_score if visual else lexical


def check_filters(row, filters):
    return all(not filters.get(k) or row[k] == filters[k] for k in ("line","category","station","status")) and (
        not filters.get("since") or row["found"] >= filters["since"])


def search(db, data):
    query = str(data.get("query","")).strip()
    photo, visual = data.get("photo"), data.get("visual")
    filters = data.get("filters") or {}
    plan = journey_plan(data.get("journey"))
    has_query = bool(query or photo or visual)
    rows = [r for r in db.execute("SELECT * FROM items ORDER BY created DESC") if check_filters(r, filters)]
    scores = {}
    if ENGINE and (query or photo) and rows:
        query_vector = ENGINE.encode(query, photo)
        text_positions, text_vectors, image_positions, image_vectors = [], [], [], []
        for i, row in enumerate(rows):
            if photo and not row["photo"]:
                continue
            stored = json.loads(row["embedding"]) if row["embedding"] else None
            if not isinstance(stored, dict) or stored.get("model") != ENGINE.model_id:
                stored = ENGINE.item_embedding(row["title"]+" "+row["description"], row["photo"])
                db.execute("UPDATE items SET embedding=? WHERE id=?", (json.dumps(stored),row["id"]))
            if not photo:
                text_positions.append(i); text_vectors.append(stored["text"])
            if stored["image"] is not None:
                image_positions.append(i); image_vectors.append(stored["image"])
        if text_vectors:
            scores.update({text_positions[i]:similarity for i,similarity in ENGINE.rank(query_vector,text_vectors).items()})
        if image_vectors:
            for i, similarity in ENGINE.rank(query_vector,image_vectors).items():
                position = image_positions[i]
                scores[position] = similarity if photo else max(scores.get(position,0), min(1,similarity*1.45))
    results = []
    for i, row in enumerate(rows):
        if query or photo or visual:
            if ENGINE and (query or photo):
                if i not in scores:
                    continue
                score = scores[i]
                if query and not photo:
                    score = max(score, .65*score + .35*item_score(query,None,row))
                if score < .12:
                    continue
            else:
                score = item_score(query, visual, row)
            if score <= 0:
                continue
        else:
            score = None
        item = public_item(row)
        if plan:
            evidence = journey_match(row, plan, score or 0, has_query)
            if evidence is None:
                continue
            score = evidence["score"]
            item["journey_match"] = evidence
        item["score"] = round(score, 3) if score is not None else None
        results.append(item)
    if has_query or plan:
        results.sort(key=lambda r: r["score"], reverse=True)
    return results[: min(100, max(1, int(data.get("limit", 50))))]


def required(data, key, maximum=500):
    value = str(data.get(key,"")).strip()
    if not value or len(value) > maximum:
        raise ValueError(f"Enter a valid {key} (up to {maximum} characters).")
    return value


def add_item(db, data):
    title, description = required(data,"title",100), required(data,"description")
    category, line, station = (required(data,k,60) for k in ("category","line","station"))
    if category not in CATEGORIES or station not in STATIONS.get(line,[]):
        raise ValueError("Choose a valid category, metro line and station.")
    found = date.fromisoformat(required(data,"found",10)).isoformat()
    if found > date.today().isoformat():
        raise ValueError("Found date cannot be in the future.")
    photo, visual = data.get("photo"), data.get("visual")
    if photo and (not isinstance(photo,str) or not photo.startswith("data:image/jpeg;base64,") or len(photo)>2_000_000):
        raise ValueError("Choose a supported image under the size limit.")
    if visual and (not isinstance(visual,list) or len(visual)!=64 or any(not isinstance(v,(int,float)) or not math.isfinite(v) or v<0 for v in visual)):
        raise ValueError("Invalid image features.")
    if photo:
        duplicate = db.execute("SELECT id FROM items WHERE photo=? AND status='Waiting'",(photo,)).fetchone()
        if duplicate:
            raise ValueError(f"This photo is already registered as {duplicate['id']}.")
    item_id = "MF-" + uuid.uuid4().hex[:8].upper()
    embedding = ENGINE.item_embedding(title+" "+description, photo) if ENGINE else None
    db.execute("INSERT INTO items (id,title,description,category,line,station,found,photo,visual,embedding,status,created) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
               (item_id,title,description,category,line,station,found,photo,json.dumps(visual) if visual else None,
                json.dumps(embedding) if embedding else None,"Waiting",now()))
    row = db.execute("SELECT * FROM items WHERE id=?",(item_id,)).fetchone()
    for watch in db.execute("SELECT * FROM watches WHERE active=1"):
        if not check_filters(row,dict(watch)):
            continue
        score = cosine(ENGINE.encode(watch["query"]), embedding["image"] or embedding["text"]) if ENGINE else item_score(watch["query"],None,row)
        if watch["journey"]:
            plan = journey_plan(json.loads(watch["journey"]))
            evidence = journey_match(row, plan, score, True)
            if not evidence or evidence["location"] == "Outside your route":
                continue
            score = evidence["score"] if score >= (.25 if ENGINE else .45) else 0
        if score >= (.25 if ENGINE else .45):
            db.execute("INSERT OR IGNORE INTO alerts VALUES (?,?,?,?,?,0)",
                       (uuid.uuid4().hex,watch["id"],item_id,score,now()))
    return public_item(row)


class Handler(BaseHTTPRequestHandler):
    def token(self):
        return self.headers.get("Authorization", "").removeprefix("Bearer ")

    def staff(self):
        session = SESSIONS.get(self.token())
        if session and session["expires"] > time.time():
            return session["staff"]
        return None

    def send_json(self, value, status=200):
        raw = json.dumps(value).encode()
        self.send_response(status)
        self.send_header("Content-Type","application/json; charset=utf-8")
        self.send_header("Content-Length",str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        path = urlparse(self.path).path
        if path in ("/","/app.js","/styles.css"):
            filename = "index.html" if path=="/" else path[1:]
            raw = (ROOT / "public" / filename).read_bytes()
            self.send_response(200)
            self.send_header("Content-Type",{"index.html":"text/html","app.js":"text/javascript","styles.css":"text/css"}[filename]+"; charset=utf-8")
            self.send_header("Content-Length",str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
            return
        with connect() as db:
            if path=="/api/health":
                self.send_json({"ready":True,"engine":"CLIP + FAISS" if ENGINE else "Offline demo","model":ENGINE.model_id if ENGINE else None})
            elif path=="/api/state":
                staff = self.staff()
                items = search(db,{"limit":100})
                staff_items = [item for item in items if authorized_for(staff,item)]
                staff_ids = {item["id"] for item in staff_items}
                self.send_json({"items":items,"staff":staff,"staffItems":staff_items,"stations":STATIONS,"categories":CATEGORIES,
                    "watches":[{**dict(r),"journey":json.loads(r["journey"]) if r["journey"] else None} for r in db.execute("SELECT * FROM watches WHERE active=1 ORDER BY created DESC")],
                    "alerts":[dict(r) for r in db.execute("SELECT a.*, i.title, i.station, w.query FROM alerts a JOIN items i ON i.id=a.item_id JOIN watches w ON w.id=a.watch_id ORDER BY a.created DESC")],
                    "claims":[dict(r) for r in db.execute("SELECT c.*, i.title FROM claims c JOIN items i ON i.id=c.item_id ORDER BY c.created DESC") if r["item_id"] in staff_ids],
                    "engine":"CLIP + FAISS" if ENGINE else "Offline demo"})
            else:
                self.send_json({"error":"Not found"},404)

    def do_POST(self):
        try:
            length = int(self.headers.get("Content-Length",0))
            if length > 3_000_000:
                raise ValueError("Request is too large.")
            data=json.loads(self.rfile.read(length))
            with connect() as db:
                path=self.path
                if path=="/api/login":
                    username = re.sub(r"\s*\.\s*", ".", str(data.get("username","")).strip().lower())
                    account = ACCOUNTS.get(username)
                    if not account or not hmac.compare_digest(account["password"], str(data.get("password",""))):
                        self.send_json({"error":"Invalid staff ID or password."},401)
                        return
                    staff = {key:value for key,value in account.items() if key!="password"}
                    staff["username"] = username
                    token = secrets.token_urlsafe(32)
                    SESSIONS[token] = {"staff":staff,"expires":time.time()+8*3600}
                    result={"token":token,"staff":staff}
                elif path=="/api/logout":
                    SESSIONS.pop(self.token(),None)
                    result={"ok":True}
                elif path=="/api/journey":
                    result=journey_plan(data)
                elif path=="/api/search":
                    result=search(db,data)
                elif path=="/api/items":
                    staff = self.staff()
                    if not staff:
                        self.send_json({"error":"Staff login required."},401)
                        return
                    if staff["role"]=="security" and not authorized_for(staff,data):
                        self.send_json({"error":"You can only register items at your assigned station."},403)
                        return
                    result=add_item(db,data)
                elif path=="/api/watches":
                    query=required(data,"query",250)
                    line,category=data.get("line",""),data.get("category","")
                    if (line and line not in STATIONS) or (category and category not in CATEGORIES):
                        raise ValueError("Invalid watch filter.")
                    plan = journey_plan(data.get("journey"))
                    journey = json.dumps({k: plan[k] for k in ("origin","destination","lost_date")}) if plan else None
                    db.execute("INSERT INTO watches (id,query,line,category,created,active,journey) VALUES (?,?,?,?,?,1,?)",(uuid.uuid4().hex,query,line,category,now(),journey))
                    result={"ok":True}
                elif path=="/api/watches/remove":
                    db.execute("UPDATE watches SET active=0 WHERE id=?",(data.get("id"),))
                    result={"ok":True}
                elif path=="/api/alerts/read":
                    db.execute("UPDATE alerts SET seen=1")
                    result={"ok":True}
                elif path=="/api/claims":
                    db.execute("BEGIN IMMEDIATE")
                    item=db.execute("SELECT * FROM items WHERE id=? AND status='Waiting'",(data.get("item_id"),)).fetchone()
                    if not item: raise ValueError("This item is no longer available.")
                    db.execute("INSERT INTO claims VALUES (?,?,?,?,?,'Pending',?)",
                               (uuid.uuid4().hex,item["id"],required(data,"name",100),required(data,"contact",150),required(data,"proof"),now()))
                    result={"ok":True}
                elif path=="/api/claims/review":
                    db.execute("BEGIN IMMEDIATE")
                    claim=db.execute("SELECT * FROM claims WHERE id=? AND status='Pending'",(data.get("id"),)).fetchone()
                    staff = self.staff()
                    item = db.execute("SELECT * FROM items WHERE id=?",(claim["item_id"],)).fetchone() if claim else None
                    if not item or not authorized_for(staff,item):
                        self.send_json({"error":"You do not have access to this claim."},403)
                        return
                    decision=data.get("decision")
                    if not claim or decision not in ("Approved","Rejected"): raise ValueError("Invalid claim decision.")
                    if decision=="Approved":
                        updated=db.execute("UPDATE items SET status='Claimed' WHERE id=? AND status='Waiting'",(claim["item_id"],))
                        if not updated.rowcount: raise ValueError("Item already claimed.")
                        db.execute("UPDATE claims SET status='Rejected' WHERE item_id=? AND id!=? AND status='Pending'",(claim["item_id"],claim["id"]))
                    db.execute("UPDATE claims SET status=? WHERE id=?",(decision,claim["id"]))
                    result={"ok":True}
                else:
                    self.send_json({"error":"Not found"},404)
                    return
            self.send_json(result)
        except (ValueError, TypeError, KeyError, json.JSONDecodeError) as exc:
            self.send_json({"error":str(exc)},400)


if __name__ == "__main__":
    init()
    port=int(os.environ.get("PORT","8000"))
    print(f"MetroFind running at http://localhost:{port}",flush=True)
    ThreadingHTTPServer((os.environ.get("METRO_HOST","127.0.0.1"),port),Handler).serve_forever()


