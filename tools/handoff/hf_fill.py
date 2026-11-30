"""Verification only: fetch images for cards the first stand-in source lacks, from the
LeoTri/pokemon-card-catalogue dataset (keyed by TCGdex ids). Writes files + a manifest; no DB writes."""
import io, json, sqlite3, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import httpx, pyarrow.parquet as pq
from PIL import Image
rows = pq.read_table("scratch/hf/metadata.parquet", columns=["tcgdex_id", "language", "kind"]).to_pylist()
db = sqlite3.connect("data/reference.db")
missing = {r[0]: r[1] for r in db.execute("select id, set_id from cards where image_path is null")}
want = sorted(i for i, r in enumerate(rows) if r["language"] == "en" and r["kind"] == "card" and r["tcgdex_id"] in missing)
client = httpx.Client(timeout=60, follow_redirects=True)
API = "https://datasets-server.huggingface.co/rows?dataset=LeoTri/pokemon-card-catalogue&config=default&split=train"
pages = sorted({i // 100 for i in want}); wanted = set(want); out = {}
def get(url):
    for a in range(5):
        try:
            r = client.get(url)
            if r.status_code == 429: time.sleep(10 * (a + 1)); continue
            r.raise_for_status(); return r
        except Exception: time.sleep(2 + a)
    return None
def save(job):
    card_id, url = job
    r = get(url)
    if r is None: return None
    dest = Path("data/images") / missing[card_id] / f"{card_id}.webp"
    dest.parent.mkdir(parents=True, exist_ok=True)
    Image.open(io.BytesIO(r.content)).convert("RGB").resize((245, 337), Image.LANCZOS).save(dest, "WEBP", quality=80)
    return card_id, str(dest)
with ThreadPoolExecutor(8) as pool:
    for n, page in enumerate(pages, 1):
        r = get(f"{API}&offset={page * 100}&length=100")
        if r is None: print("page failed", page, flush=True); continue
        jobs = []
        for item in r.json()["rows"]:
            row = item["row"]
            if item["row_idx"] in wanted and row["language"] == "en" and row["tcgdex_id"] in missing:
                jobs.append((row["tcgdex_id"], row["image"]["src"]))
        for res in pool.map(save, jobs):
            if res: out[res[0]] = res[1]
        if n % 10 == 0: print(f"{n}/{len(pages)} pages, {len(out)} saved", flush=True)
        time.sleep(0.3)
Path("scratch/hf/filled.json").write_text(json.dumps(out)); print("DONE", len(out), "of", len(want), flush=True)
