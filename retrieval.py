"""CPU CLIP embeddings and filtered FAISS similarity search."""
from __future__ import annotations

import base64
import io
import os
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parent


class ClipEngine:
    def __init__(self):
        import torch
        import open_clip
        import faiss
        import numpy as np
        from PIL import Image, ImageOps

        self.torch, self.faiss, self.np = torch, faiss, np
        self.Image, self.ImageOps = Image, ImageOps
        self.checkpoint = os.environ.get("METRO_CLIP_WEIGHTS", "openai")
        self.model_id = "ViT-B-32-quickgelu:" + self.checkpoint
        self.dimension = 512
        self.lock = threading.RLock()
        torch.set_num_threads(max(1, int(os.environ.get("METRO_THREADS", "4"))))
        faiss.omp_set_num_threads(max(1, int(os.environ.get("METRO_THREADS", "4"))))
        cache = Path(os.environ.get("METRO_MODEL_CACHE", ROOT / "data" / "models"))
        cache.mkdir(parents=True, exist_ok=True)
        self.model, _, self.preprocess = open_clip.create_model_and_transforms(
            "ViT-B-32-quickgelu", pretrained=self.checkpoint, cache_dir=str(cache))
        self.model.eval()
        self.tokenizer = open_clip.get_tokenizer("ViT-B-32-quickgelu")

    def _normalized(self, values):
        return self.torch.nn.functional.normalize(values.float(), dim=-1).cpu().numpy().astype("float32")

    def text_vectors(self, texts):
        with self.lock, self.torch.inference_mode():
            return self._normalized(self.model.encode_text(self.tokenizer(list(texts))))

    def image_vectors(self, images):
        with self.lock, self.torch.inference_mode():
            tensor = self.torch.stack([self.preprocess(self.ImageOps.exif_transpose(image).convert("RGB")) for image in images])
            return self._normalized(self.model.encode_image(tensor))

    def decode_photo(self, photo):
        try:
            if not photo.startswith("data:image/jpeg;base64,") or len(photo) > 2_000_000:
                raise ValueError("Invalid image upload.")
            image = self.Image.open(io.BytesIO(base64.b64decode(photo.split(",", 1)[1], validate=True)))
            if image.width * image.height > 10_000_000:
                raise ValueError("Image is too large.")
            return image.convert("RGB")
        except (AttributeError, OSError, ValueError, TypeError) as exc:
            raise ValueError("Unable to read uploaded JPEG.") from exc

    def encode(self, text="", photo=None):
        if photo:
            return self.image_vectors([self.decode_photo(photo)])[0].tolist()
        return self.text_vectors([text])[0].tolist()

    def index(self, vectors, approximate=False):
        matrix = self.np.ascontiguousarray(vectors, dtype="float32")
        if matrix.ndim != 2 or matrix.shape[1] != self.dimension or not len(matrix):
            raise ValueError("Expected a non-empty matrix of 512-dimensional vectors.")
        if approximate:
            index = self.faiss.IndexHNSWFlat(self.dimension, 32, self.faiss.METRIC_INNER_PRODUCT)
            index.hnsw.efConstruction = 80
            index.hnsw.efSearch = 64
        else:
            index = self.faiss.IndexFlatIP(self.dimension)
        index.add(matrix)
        return index

    def rank(self, query, vectors):
        if not vectors:
            return {}
        index = self.index(vectors)
        scores, ids = index.search(self.np.asarray([query], dtype="float32"), len(vectors))
        return {int(i): float(s) for i, s in zip(ids[0], scores[0]) if i >= 0}

    def item_embedding(self, text, photo):
        return {
            "model": self.model_id,
            "text": self.encode(text),
            "image": self.encode(photo=photo) if photo else None,
        }

