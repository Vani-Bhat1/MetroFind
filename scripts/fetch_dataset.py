"""Fetch a reproducible, licensed subset of real Open Images V7 object photos."""
import argparse
import csv
import json
import random
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / "data" / "openimages-cache"
MANIFEST = ROOT / "data" / "openimages-manifest.json"
CLASSES = ("Backpack", "Handbag", "Umbrella", "Bottle", "Mobile phone", "Laptop")
SOURCES = {
    "classes.csv": "https://storage.googleapis.com/openimages/v7/oidv7-class-descriptions-boxable.csv",
    "boxes.csv": "https://storage.googleapis.com/openimages/v5/validation-annotations-bbox.csv",
    "metadata.csv": "https://storage.googleapis.com/openimages/2018_04/validation/validation-images-with-rotation.csv",
}


def fetch(url, target):
    if target.exists() and target.stat().st_size:
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    for attempt in range(3):
        try:
            with urllib.request.urlopen(url, timeout=60) as response:
                data = response.read()
            if not data:
                raise ValueError("empty response")
            temp = target.with_suffix(target.suffix + ".part")
            temp.write_bytes(data)
            temp.replace(target)
            return
        except Exception:
            if attempt == 2:
                raise


def select(per_class):
    for name, url in SOURCES.items():
        print("Fetching", name, flush=True)
        fetch(url, CACHE / name)
    with (CACHE / "classes.csv").open(encoding="utf-8-sig") as stream:
        labels = {name: label for label, name in csv.reader(stream)}
    missing = set(CLASSES) - labels.keys()
    if missing:
        raise ValueError(f"Missing classes: {missing}")
    names = {labels[name]: name for name in CLASSES}
    metadata = {}
    with (CACHE / "metadata.csv").open(encoding="utf-8-sig") as stream:
        for row in csv.DictReader(stream):
            license_url = row.get("License", "")
            if "creativecommons.org/licenses/by/" in license_url.lower():
                metadata[row["ImageID"]] = row
    grouped = {name: [] for name in CLASSES}
    with (CACHE / "boxes.csv").open(encoding="utf-8-sig") as stream:
        for row in csv.DictReader(stream):
            image_id, label = row["ImageID"], row["LabelName"]
            if label not in names or image_id not in metadata or row["IsGroupOf"] == "1" or row["IsOccluded"] == "1":
                continue
            box = [float(row[key]) for key in ("XMin", "YMin", "XMax", "YMax")]
            if box[2]-box[0] < .15 or box[3]-box[1] < .15:
                continue
            m = metadata[image_id]
            grouped[names[label]].append({
                "id": image_id, "label": names[label], "bbox": box,
                "url": f"https://open-images-dataset.s3.amazonaws.com/validation/{image_id}.jpg",
                "original_url": m.get("OriginalURL", ""), "landing_url": m.get("OriginalLandingURL",""),
                "license": m["License"], "author": m.get("Author",""), "title": m.get("Title",""),
            })
    rng = random.Random(2026)
    seen, selected = set(), []
    for name, items in grouped.items():
        rng.shuffle(items)
        count = 0
        for item in items:
            if item["id"] in seen:
                continue
            seen.add(item["id"]); selected.append(item); count += 1
            if count == per_class:
                break
        if count < per_class:
            raise ValueError(f"{name}: only {count} eligible photographs")
    return selected


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--per-class", type=int, default=12)
    parser.add_argument("--reselect", action="store_true")
    args = parser.parse_args()
    if MANIFEST.exists() and not args.reselect:
        selected = json.loads(MANIFEST.read_text(encoding="utf-8"))["images"]
    else:
        selected = select(args.per_class)
        MANIFEST.write_text(json.dumps({"dataset":"Open Images V7 validation","seed":2026,"images":selected}, indent=2), encoding="utf-8")
    def download(item):
        fetch(item["url"], CACHE / "images" / (item["id"] + ".jpg"))
        return item["id"]
    with ThreadPoolExecutor(max_workers=8) as executor:
        for count, image_id in enumerate(executor.map(download, selected),1):
            if count % 10 == 0 or count == len(selected):
                print(f"Downloaded {count}/{len(selected)}", flush=True)
    print(f"Manifest: {MANIFEST}", flush=True)


if __name__ == "__main__":
    main()

