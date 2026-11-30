"""Internal evaluation only (CC BY-NC 4.0): real listing photos of ungraded non-English cards."""
import json, time, collections, re
from pathlib import Path
import httpx
client = httpx.Client(timeout=60, follow_redirects=True)
API = "https://datasets-server.huggingface.co/rows?dataset=LeoTri/pokemon-card-photos&config=eval-ebay&split=train"
known = {(r["language"], r["tcgdex_id"]) for r in json.load(open("scratch/l10n_chunks/rows.json"))}
out = Path("data/eval/real_l10n"); out.mkdir(parents=True, exist_ok=True)
def get(url):
    for a in range(6):
        try:
            r = client.get(url)
            if r.status_code == 429: time.sleep(15 * (a + 1)); continue
            r.raise_for_status(); return r
        except Exception: time.sleep(2 + 2 * a)
langs = collections.Counter(); stats = collections.Counter(); offset = 0
while True:
    r = get(f"{API}&offset={offset}&length=100")
    if r is None: break
    rows = r.json().get("rows", [])
    if not rows: break
    for it in rows:
        row = it["row"]
        if row.get("graded") or row.get("lot") or not row.get("card_id"): continue
        lang, cid = row.get("language"), row["card_id"]
        if lang == "en": continue
        langs[lang] += 1
        if (lang, cid) not in known: stats["not_in_our_data"] += 1; continue
        img = get(row["image"]["src"])
        if img is None: continue
        (out / f"{lang}__{re.sub(r'[^A-Za-z0-9._-]', '_', cid)}__{it['row_idx']}.jpg").write_bytes(img.content); stats["saved"] += 1
        with open(out / "labels.jsonl", "a") as f: f.write(json.dumps({"file": f"{lang}__{re.sub(r'[^A-Za-z0-9._-]', '_', cid)}__{it['row_idx']}.jpg", "lang": lang, "id": cid}) + "\n")
    offset += 100; time.sleep(0.3)
print("non-English ungraded photos by language:", dict(langs)); print(dict(stats))
