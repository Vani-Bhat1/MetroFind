# MetroFind · Journey-aware lost-property recovery

MetroFind is an independent portfolio project designed around a common commuter problem: people remember where they traveled, but may not know exactly where they left an item. Recovered items are searchable across a simplified metro network, with station-scoped staff permissions, ownership review and route-specific alerts.

**[Launch the live public demo](https://metrofind-vani.determinedcoral64.chatgpt.site)**

The deployment is a public simulation using fictional recovery locations and licensed example photographs. Please enter demo data only.

## What makes it different

- **Journey reconstruction:** breadth-first search over a connected metro graph identifies intermediate reporting stations, interchange points and nearby recovery locations.
- **Explainable retrieval:** the system combines image/text similarity with route proximity and recovery date, and displays why a result was prioritized.
- **Multimodal search:** CLIP puts image and text in a shared 512-dimensional embedding space, and FAISS ranks filtered candidates on the Python backend. Precomputed item embeddings are persisted in SQLite.
- **Operations workflow:** station security registers found items at an assigned station, administrators review across stations, and passengers can save journey watches and submit ownership claims.
- **Public demo:** shared Cloudflare D1 records, expiring staff sessions, browser-scoped watches and optional browser-local quantized CLIP inference. The hosted Worker calculates cosine similarity, while the native Python engine uses FAISS.

## Quick start

Open [MetroFind.html](MetroFind.html) directly in Chrome for a standalone offline demonstration, or use the public demo above. Neither requires a Python installation.

To run the full CPU ML engine on Windows from the project folder:

    python -m venv .venv
    .\.venv\Scripts\python.exe -m pip install torch==2.16.0 torchvision==0.29.2 --index-url https://download.pytorch.org/whl/cpu
    .\.venv\Scripts\python.exe -m pip install -r requirements-ml.txt
    .\Run-MetroFind-AI.cmd

Visit http://127.0.0.1:8000. First use downloads the OpenCLIP checkpoint into the project's ignored data/models cache. The tested environment is Python 3.14.5, Windows CPU and four compute threads. For Linux/macOS, install equivalent CPU wheels, set METRO_ENGINE=clip and run python server.py. To run without ML dependencies, use python server.py directly (offline matching).

The dataset sample catalog ships with six licensed example photos and illustrative recovery locations; the original six fictional entries are included as metadata-only demo records. Existing SQLite records are preserved. New records get image and text embeddings when the CLIP engine is active.

### Staff demo accounts

| Staff ID | Demo password | Role |
|---|---|---|
| security | Metro123 | MG Road (Purple Line) |
| security.green | Metro123 | Majestic (Green Line) |
| security.mahalakshmi | Metro123 | Mahalakshmi (Green Line) |
| admin | Admin123 | All represented stations |

Click **Staff login** and select a demo account. Staff can register photos and review claims only for their assigned station; admins have network-wide access. Demo credentials are intentionally public and must be replaced for any real operator deployment.

## Reproducible evaluation

The benchmark uses **72 real Open Images validation photographs**, cropped using published bounding boxes, across six categories: backpack, handbag, umbrella, bottle, mobile phone and laptop. There are 48 gallery photographs, 24 disjoint real query photographs, 18 text prompts and 24 same-crop transformation probes.

| Test | Queries | Hit@1 | Hit@5 |
|---|---:|---:|---:|
| Independent photo-to-category, CLIP | 24 | 91.67% | 95.83% |
| Independent photo-to-category, RGB baseline | 24 | 16.67% | 50.00% |
| Text-to-category, CLIP | 18 | 100.00% | 100.00% |
| Simulated same-instance perturbation, CLIP | 24 | 100.00% | 100.00% |
| Simulated same-instance perturbation, RGB | 24 | 16.67% | 41.67% |

On the tested CPU, FAISS exact top-5 search over the 48-vector gallery had p95 **0.0051 ms** (200 warm queries; excludes encoder and API time). CLIP text encoding p95 was **50.30 ms**, and image encoding p95 was **92.22 ms** (six single-item queries each).

An additional warm **end-to-end HTTP benchmark** measured p95 **96.29 ms** for text search (30 requests) and **141.28 ms** for photo search (18 requests) over 12 demo records. See [API timing protocol](docs/api-benchmark.json).

Run:

    .\.venv\Scripts\python.exe scripts/fetch_dataset.py
    .\.venv\Scripts\python.exe scripts/benchmark.py
    .\.venv\Scripts\python.exe scripts/benchmark_api.py

The live site was verified with browser CLIP: a touchscreen smartphone query ranked the phone first, and uploading the licensed backpack fixture ranked the matching backpack first. The browser model loads on demand.

See [protocol, results and limitations](docs/BENCHMARK.md), [machine-readable metrics](docs/benchmark-results.json), and [the frozen image manifest with individual licenses and attribution](data/openimages-manifest.json).

The results measure category retrieval on object-photo proxies. The instance test alters the same source crop, so it does not establish performance on independently photographed belongings. There are no actual station incident records or field-tested recovery rates.

## Architecture

```mermaid
flowchart LR
  S[Station security] --> A[Registration API]
  A --> DB[(SQLite/D1 item and claims database)]
  A --> CLIP[CLIP image/text encoder]
  CLIP --> F[FAISS exact similarity index]
  P[Passenger] --> Q[Photo/text query]
  Q --> CLIP
  P --> G[Journey graph BFS]
  DB --> R[Filtered candidates]
  F --> R
  G --> R
  R --> E[Explainable ranked results]
  DB --> W[Journey-specific watches and alerts]
```

The diagram depicts the native backend. The free hosted version executes optional CLIP in the visitor's browser and ranks vectors in the Worker against durable D1 records.

### Journey scoring

Enter boarding and exit stations and the date of travel. Among content matches, the journey score combines 65% item similarity, 25% route proximity and 10% date. Items found before the trip are excluded. Route-only browsing uses 80% proximity and 20% date. Strong content matches can appear outside the corridor with a visible explanation. Saved route watches use text matching within and near the corridor. Scores are ranking heuristics, not verified ownership probabilities.

The represented network includes selected Purple, Green and Yellow Line stations, with transfers at Majestic and RV Road. Some real-world intermediate stations are omitted.

### Source map

| Path | Responsibility |
|---|---|
| server.py | HTTP API, SQLite storage, role authorization, search/recovery workflow |
| retrieval.py | OpenCLIP CPU inference and exact FAISS index |
| journey.py / journey.js | Route graph and explainable scoring |
| public/ | Responsive passenger and station interface |
| standalone-api.js / build-standalone.py | Browser-local demo and portable build |
| cloud/ | Hosted Worker, browser CLIP adapter and database migration |
| scripts/ | Dataset acquisition, evaluation, deployment build and integration tests |
| data/ | Licensed sample catalog and reproducible image selection |
| docs/ | Benchmarks and architecture details |

### Verify and build

    python scripts/test_backend.py
    python build-standalone.py
    python scripts/build_hosted.py
    node scripts/test_hosted.mjs

The hosted build uses a local placeholder Site identity if none has been provided. To deploy through Sites, create your own project, set METRO_SITE_PROJECT_ID to that ID for the first build, declare the D1 binding and publish the generated hosted/dist artifact with its migration. The Python API is also deployable on a container host with a persistent SQLite volume; set METRO_HOST=0.0.0.0 and METRO_DB to the volume path.

## Data, dependencies and responsible use

- Open Images V7 validation annotations and individually licensed images (attribution and image URLs in the manifest). [Dataset and download documentation](https://storage.googleapis.com/openimages/web/download_v7.html).
- OpenCLIP and OpenAI CLIP ViT-B/32. [OpenCLIP](https://github.com/mlfoundations/open_clip) · [CLIP](https://github.com/openai/CLIP).
- FAISS by Meta, MIT license. [FAISS](https://github.com/facebookresearch/faiss).
- Browser CLIP uses quantized ONNX models via [Transformers.js](https://huggingface.co/docs/transformers.js) and [Xenova's OpenAI CLIP conversion](https://huggingface.co/Xenova/clip-vit-base-patch32).
- More background motivation comes from the independently published "Metro lost-and-found" project guide, episode 11 of Projects That Get You Hired.

This is an independent prototype, not affiliated with BMRCL. The hosted application is an intentionally public, bounded demonstration. Demo staff accounts, illustrative station topology, small corpus, browser-dependent model availability and limited alert delivery need further development before an actual deployment to a transport operator. Real deployment requires individual staff credentials, protected contact details, upload moderation, auditable custody, official station data, and validation with independently photographed real recovery items.
