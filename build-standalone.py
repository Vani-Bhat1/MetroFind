from pathlib import Path

root = Path(__file__).resolve().parent
public = root / "public"
html = (public / "index.html").read_text(encoding="utf-8-sig")
css = (public / "styles.css").read_text(encoding="utf-8-sig")
js = (public / "app.js").read_text(encoding="utf-8-sig")
catalog = (root / "data" / "demo-catalog.json").read_text(encoding="utf-8") if (root / "data" / "demo-catalog.json").exists() else "[]"
local = "const DATASET_DEMO = " + catalog + ";\n" + (root / "journey.js").read_text(encoding="utf-8-sig") + "\n" + (root / "standalone-api.js").read_text(encoding="utf-8-sig")
js = js[:js.index("let staffToken=")] + local + js[js.index("function toast"):]
html = html.replace('<link rel="stylesheet" href="/styles.css">', '<style>' + css + '</style>')
html = html.replace('<script src="/app.js"></script>', '<script>' + js + '</script>').replace('href="/"','href="#"')
(root / "MetroFind.html").write_text(html, encoding="utf-8")
