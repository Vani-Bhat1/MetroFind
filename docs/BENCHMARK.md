# Retrieval benchmark results

## Protocol
Open Images V7 validation, deterministic seed 2026; bounding-box crops; independent image ids for category retrieval; mirrored/darkened same-crop instance proxy; no fine-tuning or metro incident records.

Model: ViT-B-32-quickgelu:openai; 72 images across 6 classes, 48 gallery images and 24 held-out query images.

| Test | Queries | Hit@1 | Hit@5 | MRR@5 |
|---|---:|---:|---:|---:|
| category photo clip | 24 | 91.7% | 95.8% | 0.938 |
| category photo rgb | 24 | 16.7% | 50.0% | 0.292 |
| category text clip | 18 | 100.0% | 100.0% | 1.000 |
| instance proxy clip | 24 | 100.0% | 100.0% | 1.000 |
| instance proxy rgb | 24 | 16.7% | 41.7% | 0.244 |

| Operation | Median (ms) | P95 (ms) |
|---|---:|---:|
| faiss top5 | 0.0042 | 0.0051 |
| text encoding | 47.0546 | 50.2971 |
| image encoding | 79.854 | 92.2235 |

Index payload: 98,304 bytes of float32 embeddings, excluding library overhead.

These results describe the selected object-photo proxy and this CPU. Hit@5 is success in finding at least one relevant gallery entry. Category relevance is not ownership identification. The instance proxy changes brightness and horizontally mirrors a single crop; independent views of the same object are still needed. No claim about real-world metro accuracy, deployment latency or recovery rate is made.

Reproduction: python scripts/fetch_dataset.py, then python scripts/benchmark.py using the ML environment. See data/openimages-manifest.json for image IDs, source URLs, authors and license URLs.

## End-to-end local API timing

Warm local HTTP API; 12 seeded records, six licensed photo fixtures, result limit 5. Includes JSON encoding/decoding, SQLite reads, CLIP inference, filtered FAISS ranking and result serialization; excludes startup/model download. Sequential loopback requests.

| Operation | Requests | Median (ms) | P95 (ms) |
|---|---:|---:|---:|
| Text search | 30 | 75.68 | 96.29 |
| Photo search | 18 | 115.83 | 141.28 |

Reproduce with python scripts/benchmark_api.py after downloading the model. These are local measurements, separate from hosted browser inference.
