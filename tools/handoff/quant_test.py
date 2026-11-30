"""Does an 8-bit version of the image model keep its accuracy? Picture-only match on the 162 real photos."""
import json, sqlite3, sys, time, numpy as np
from pathlib import Path
from PIL import Image
from onnxruntime.quantization import QuantType, quantize_dynamic
from app.signals.embedding import load_embedder
src = "data/models/dinov2s-ft-v1.onnx"; dst = "scratch/dinov2s-ft-v1.int8.onnx"
if not Path(dst).exists(): quantize_dynamic(src, dst, weight_type=QuantType.QUInt8)
print("sizes MB:", round(Path(src).stat().st_size / 1e6, 1), "->", round(Path(dst).stat().st_size / 1e6, 1), flush=True)
ids = json.loads(Path("data/index/row_ids.json").read_text())
paths = dict(sqlite3.connect("data/reference.db").execute("select id, image_path from cards where image_path is not null"))
q = load_embedder(dst); f = load_embedder(src)
probe = [np.asarray(Image.open(paths[i]).convert("RGB")) for i in ids[:64]]
t = time.perf_counter(); a = np.stack(f.embed_batch(probe)); tf = time.perf_counter() - t
t = time.perf_counter(); b = np.stack(q.embed_batch(probe)); tq = time.perf_counter() - t
print("cosine float vs int8 on 64 cards: min %.4f median %.4f | time float %.1fs int8 %.1fs" % ((a * b).sum(1).min(), np.median((a * b).sum(1)), tf, tq), flush=True)
out = []
for i in range(0, len(ids), 32):
    out.extend(q.embed_batch([np.asarray(Image.open(paths[c]).convert("RGB")) for c in ids[i:i + 32]]))
    if i % 4800 == 0: print("indexed", i, flush=True)
index = np.stack(out).astype(np.float32); np.save("scratch/emb_full_int8.npy", index)
man = json.loads(Path("scratch/parity/manifest.json").read_text()); ref = np.load("data/index/emb_full.npy"); r8 = rf = 0
for m in man:
    card = np.asarray(Image.open(Path("scratch/parity/crops") / m["file"]).convert("RGB"))
    r8 += ids[int(np.argmax(index @ q.embed(card)))] == m["truth"]; rf += ids[int(np.argmax(ref @ f.embed(card)))] == m["truth"]
print("picture-only top-1 on 162 real photos: float", rf, "| int8 (index rebuilt with int8)", r8, flush=True)
