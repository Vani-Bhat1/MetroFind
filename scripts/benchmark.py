"""Reproducible category and simulated instance retrieval benchmark."""
import base64
import io
import json
import platform
import statistics
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from retrieval import ClipEngine

PROMPTS = {
    "Backpack": ["a backpack", "a travel rucksack with shoulder straps", "a school bag worn on the back"],
    "Handbag": ["a handbag", "a purse with a carry handle", "a small fashion bag"],
    "Umbrella": ["an umbrella", "a folding rain cover with a handle", "a rain umbrella"],
    "Bottle": ["a bottle", "a drink container with a cap", "a water bottle"],
    "Mobile phone": ["a mobile phone", "a touchscreen smartphone", "a handheld cellular telephone"],
    "Laptop": ["a laptop", "a portable computer with a screen and keyboard", "a notebook computer"],
}
DEMO = {
    "Backpack": ("Bag", "Purple", "MG Road"),
    "Handbag": ("Bag", "Green", "Mahalakshmi"),
    "Umbrella": ("Umbrella", "Purple", "Cubbon Park"),
    "Bottle": ("Bottle", "Yellow", "BTM Layout"),
    "Mobile phone": ("Electronics", "Green", "Majestic"),
    "Laptop": ("Electronics", "Purple", "Whitefield"),
}


def elapsed(fn):
    start = time.perf_counter()
    value = fn()
    return value, (time.perf_counter() - start) * 1000


def summarize(values, np):
    return {"median_ms": round(statistics.median(values), 4), "p95_ms": round(float(np.percentile(values, 95)), 4)}


def crop_image(engine, item):
    path = ROOT / "data" / "openimages-cache" / "images" / (item["id"] + ".jpg")
    with engine.Image.open(path) as raw:
        image = engine.ImageOps.exif_transpose(raw).convert("RGB")
        x1,y1,x2,y2 = item["bbox"]
        w,h = image.size
        cropped = image.crop((max(0,int(x1*w)),max(0,int(y1*h)),min(w,int(x2*w)),min(h,int(y2*h))))
        cropped.thumbnail((640,640))
        return cropped.copy()


def hist(image, np):
    a = np.asarray(image.resize((128,128)), dtype=np.uint8)
    bins = (a[:,:,0]>>6)*16+(a[:,:,1]>>6)*4+(a[:,:,2]>>6)
    counts = np.bincount(bins.ravel(), minlength=64).astype("float32")
    return counts / max(np.linalg.norm(counts),1e-12)


def score(index, queries, expected, gallery_labels):
    _, rankings = index.search(queries, min(5, len(gallery_labels)))
    hits1, hits5, reciprocal = [], [], []
    for expected_label, ranks in zip(expected, rankings):
        relevant = [gallery_labels[i] == expected_label for i in ranks if i >= 0]
        hits1.append(bool(relevant and relevant[0]))
        hits5.append(any(relevant))
        reciprocal.append(next((1/(i+1) for i, hit in enumerate(relevant) if hit),0))
    return {
        "queries": len(expected), "hit_at_1": round(sum(hits1)/len(hits1),4),
        "hit_at_5": round(sum(hits5)/len(hits5),4),
        "mrr_at_5": round(sum(reciprocal)/len(reciprocal),4),
    }


def vector_index(faiss, matrix):
    index = faiss.IndexFlatIP(matrix.shape[1])
    index.add(matrix)
    return index


def main():
    import open_clip
    import PIL
    from PIL import ImageEnhance

    items = json.loads((ROOT/"data"/"openimages-manifest.json").read_text(encoding="utf-8"))["images"]
    engine, startup = elapsed(ClipEngine)
    np = engine.np
    images = [crop_image(engine,item) for item in items]
    print(f"Encoding {len(images)} real object photographs...", flush=True)
    chunks=[]
    for i in range(0,len(images),8):
        chunks.append(engine.image_vectors(images[i:i+8]))
        print(f"Encoded {min(i+8,len(images))}/{len(images)}",flush=True)
    vectors=np.concatenate(chunks)
    histogram=np.stack([hist(i,np) for i in images])
    gallery, query = [], []
    for label in PROMPTS:
        indexes=[i for i,item in enumerate(items) if item["label"]==label]
        split=max(1, len(indexes)*2//3); gallery.extend(indexes[:split]);query.extend(indexes[split:])
    gallery_labels=[items[i]["label"] for i in gallery]
    query_labels=[items[i]["label"] for i in query]
    clip_index=engine.index(vectors[gallery])
    histogram_index=vector_index(engine.faiss,histogram[gallery])
    texts=[prompt for prompts in PROMPTS.values() for prompt in prompts]
    text_labels=[label for label,prompts in PROMPTS.items() for _ in prompts]
    text_vectors=engine.text_vectors(texts)
    # A separate instance proxy checks resilience to transformations of the same
    # original crop. This is not independent camera-angle evaluation.
    instance_subset=gallery[::2]
    transformed=[ImageEnhance.Brightness(engine.ImageOps.mirror(images[i])).enhance(.72) for i in instance_subset]
    transformed_vectors=np.concatenate([engine.image_vectors(transformed[i:i+8]) for i in range(0,len(transformed),8)])
    transformed_hist=np.stack([hist(image,np) for image in transformed])
    real_ids=[items[i]["id"] for i in gallery]
    instance_ids=[items[i]["id"] for i in instance_subset]
    metrics={
        "category_photo_clip":score(clip_index,vectors[query],query_labels,gallery_labels),
        "category_photo_rgb":score(histogram_index,histogram[query],query_labels,gallery_labels),
        "category_text_clip":score(clip_index,text_vectors,text_labels,gallery_labels),
        "instance_proxy_clip":score(clip_index,transformed_vectors,instance_ids,real_ids),
        "instance_proxy_rgb":score(histogram_index,transformed_hist,instance_ids,real_ids),
    }
    rank_latency=[]
    for i in range(200):
        _,ms=elapsed(lambda:clip_index.search(text_vectors[i%len(text_vectors):i%len(text_vectors)+1],5))
        rank_latency.append(ms)
    text_times=[];image_times=[]
    for i in range(6):
        _,ms=elapsed(lambda:engine.text_vectors([texts[i]]));text_times.append(ms)
        _,ms=elapsed(lambda:engine.image_vectors([images[query[i]]]));image_times.append(ms)
    report={
        "protocol":"Open Images V7 validation, deterministic seed 2026; bounding-box crops; independent image ids for category retrieval; mirrored/darkened same-crop instance proxy; no fine-tuning or metro incident records.",
        "model":engine.model_id, "dimension":engine.dimension,
        "environment":{"platform":platform.platform(),"processor":platform.processor(),"python":platform.python_version(),"torch":engine.torch.__version__,"faiss":engine.faiss.__version__,"open_clip":getattr(open_clip,"__version__","unknown"),"pillow":PIL.__version__,"threads":engine.torch.get_num_threads()},
        "dataset":{"total":len(items),"gallery":len(gallery),"held_out_images":len(query),"labels":list(PROMPTS),"text_queries":len(texts),"instance_proxy_queries":len(instance_subset)},
        "metrics":metrics,
        "latency":{"model_startup_ms":round(startup,2),"faiss_top5":summarize(rank_latency,np),"text_encoding":summarize(text_times,np),"image_encoding":summarize(image_times,np),"faiss_queries":len(rank_latency),"encoding_queries_each":len(text_times)},
        "index":{"type":"IndexFlatIP","vector_bytes":engine.dimension*4,"gallery_vector_bytes":len(gallery)*engine.dimension*4},
    }
    (ROOT/"docs"/"benchmark-results.json").write_text(json.dumps(report,indent=2),encoding="utf-8")
    rows=["# Retrieval benchmark results","","## Protocol",report["protocol"],"",
          f"Model: {engine.model_id}; {len(items)} images across {len(PROMPTS)} classes, {len(gallery)} gallery images and {len(query)} held-out query images.","",
          "| Test | Queries | Hit@1 | Hit@5 | MRR@5 |","|---|---:|---:|---:|---:|"]
    for name,m in metrics.items():
        rows.append(f"| {name.replace('_',' ')} | {m['queries']} | {m['hit_at_1']:.1%} | {m['hit_at_5']:.1%} | {m['mrr_at_5']:.3f} |")
    rows+=["","| Operation | Median (ms) | P95 (ms) |","|---|---:|---:|"]
    for operation in ("faiss_top5","text_encoding","image_encoding"):
        m=report["latency"][operation];rows.append(f"| {operation.replace('_',' ')} | {m['median_ms']} | {m['p95_ms']} |")
    rows+=["",f"Index payload: {report['index']['gallery_vector_bytes']:,} bytes of float32 embeddings, excluding library overhead.","",
           "These results describe the selected object-photo proxy and this CPU. Hit@5 is success in finding at least one relevant gallery entry. Category relevance is not ownership identification. The instance proxy changes brightness and horizontally mirrors a single crop; independent views of the same object are still needed. No claim about real-world metro accuracy, deployment latency or recovery rate is made.",
           "", "Reproduction: python scripts/fetch_dataset.py, then python scripts/benchmark.py using the ML environment. See data/openimages-manifest.json for image IDs, source URLs, authors and license URLs."]
    (ROOT/"docs"/"BENCHMARK.md").write_text("\n".join(rows)+"\n",encoding="utf-8")
    # One image per class, from the verified gallery. The records are fictional.
    catalog=[]
    for label in PROMPTS:
        i=next(i for i in gallery if items[i]["label"]==label)
        item=items[i]; category,line,station=DEMO[label]
        image=images[i].copy();image.thumbnail((480,480))
        output=io.BytesIO();image.save(output,format="JPEG",quality=76)
        photo="data:image/jpeg;base64,"+base64.b64encode(output.getvalue()).decode("ascii")
        title=label.capitalize()
        desc=f"Example {label.lower()} photograph from the benchmark dataset. Recovery location is illustrative."
        raw=np.asarray(image.resize((128,128)),dtype=np.uint8)
        bins=(raw[:,:,0]>>6)*16+(raw[:,:,1]>>6)*4+(raw[:,:,2]>>6)
        counts=np.bincount(bins.ravel(),minlength=64).astype(float)
        catalog.append({"id":"OI-"+item["id"][:10],"title":title,"description":desc,"category":category,"line":line,"station":station,"photo":photo,
            "visual":(counts/counts.sum()).tolist(),"embedding":{"model":engine.model_id,"image":vectors[i].tolist(),"text":engine.encode(title)},
            "source":{"image_id":item["id"],"author":item["author"],"url":item["landing_url"] or item["original_url"],"license":item["license"],"dataset":"Open Images V7"}})
    (ROOT/"data"/"demo-catalog.json").write_text(json.dumps(catalog,separators=(",",":")),encoding="utf-8")
    print(json.dumps(report,indent=2),flush=True)


if __name__ == "__main__":
    main()
