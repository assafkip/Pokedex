"""Internal evaluation only (CC BY-NC 4.0): real eBay listing photos of ungraded English cards."""
import json, sqlite3, time, collections
from pathlib import Path
import httpx
client = httpx.Client(timeout=60, follow_redirects=True)
API = "https://datasets-server.huggingface.co/rows?dataset=LeoTri/pokemon-card-photos&config=eval-ebay&split=train"
db = sqlite3.connect("data/reference.db")
known = {r[0] for r in db.execute("select id from cards where image_path is not null")}
out = Path("data/eval/real"); out.mkdir(parents=True, exist_ok=True)
def get(url):
    for a in range(6):
        try:
            r = client.get(url)
            if r.status_code == 429: time.sleep(15 * (a + 1)); continue
            r.raise_for_status(); return r
        except Exception: time.sleep(2 + 2 * a)
stats = collections.Counter(); offset = 0; first = True
while True:
    r = get(f"{API}&offset={offset}&length=100")
    if r is None: break
    d = r.json(); rows = d.get("rows", [])
    if not rows: break
    for it in rows:
        row = it["row"]
        if first: print({k: v for k, v in row.items() if k != "image"}, flush=True); first = False
        stats["rows"] += 1
        if row.get("graded") or row.get("lot"): stats["graded_or_lot"] += 1; continue
        cid, lang = row.get("card_id"), row.get("language")
        if not cid: stats["no_label"] += 1; continue
        if ":" in cid: lang, cid = cid.split(":", 1)
        if lang != "en": stats["other_language"] += 1; continue
        if cid not in known: stats["not_in_index"] += 1; continue
        img = get(row["image"]["src"])
        if img is None: stats["download_failed"] += 1; continue
        (out / f"{cid}__{it['row_idx']}.jpg").write_bytes(img.content); stats["saved"] += 1
    offset += 100; time.sleep(0.3)
print(dict(stats), flush=True)
