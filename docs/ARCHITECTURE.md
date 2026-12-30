# Technical architecture

## Retrieval

The 512-dimensional CLIP model is loaded once per Python process with CPU thread limits. Image and text embeddings are normalized and saved separately with the model identity. Uncached records are encoded once, and changed model identities trigger re-encoding. Text queries compare against separate metadata and image vectors through exact FAISS inner-product indexes. Image-only queries rank candidate photos. Metadata and visual scores are blended by a documented heuristic; raw cosine scores and journey fit are not calibrated probabilities.

The current FAISS path prioritizes exact reproducibility on a small dataset. An HNSW index constructor is included for experimentation; performance claims in BENCHMARK.md refer only to the actual exact index benchmark.

## Recovery and permissions

- Passenger state includes found property and browser-specific saved searches in the hosted demo.
- Security accounts are station-scoped and may create only records assigned to their station. Server sessions expire after eight hours.
- Admin accounts can review all demonstration station records.
- Approving an ownership claim transitions the item to Claimed and rejects competing pending requests.
- Private proof is served only to the logged-in demo staff with the relevant station access.

## Storage

The native research implementation uses SQLite with WAL. The free live demo uses Cloudflare D1 with explicit schema migrations. Seed records are idempotent. Browser-hosted CLIP computes query embeddings on demand; D1 persists demo item metadata, bounded JPEG images, item vectors, staff sessions, watches, alerts and claims. Cross-browser record visibility and scoped watch alerts are exercised by the hosted integration test. The hosted Worker uses exact cosine computation in JavaScript, so its latency is distinct from the local FAISS benchmark.

## Evidence boundaries

The benchmark is a category-retrieval study using 72 independently sourced real object photos, not a dataset of documented metro losses. The instance proxy checks robustness to mirroring and darkening a source crop. No clinical, operational or actual recovery performance is represented.
