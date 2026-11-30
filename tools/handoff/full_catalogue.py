"""Verification only: full TCGdex catalogue metadata + stand-in images from images.pokemontcg.io."""
import io, json, re, sqlite3, sys, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import httpx
from PIL import Image
from app.core import config
from app.reference import sync as sync_module
from app.reference.store import ReferenceStore, reference_db_path
from app.reference.tcgdex import TCGdexClient

sync_module._download_missing_images = lambda *a, **k: 0      # TCGdex image CDN is down
sync_module._download_symbols = lambda *a, **k: 0
store = ReferenceStore(reference_db_path("data"))
summary = sync_module.sync(store, TCGdexClient(config.tcgdex_base_url(), "en"), "data", fetch_details=False)
print("catalogue:", summary, flush=True)

client = httpx.Client(timeout=30, limits=httpx.Limits(max_connections=12))
norm = lambda s: re.sub(r"[^a-z0-9]", "", s.lower().replace("&", "and"))
ptcg = client.get("https://raw.githubusercontent.com/PokemonTCG/pokemon-tcg-data/master/sets/en.json").json()
by_name = {norm(s["name"]): s["id"] for s in ptcg}
db = sqlite3.connect("data/reference.db", check_same_thread=False)
sets = dict(db.execute("select id, name from sets").fetchall())
mapping = {sid: by_name[norm(name)] for sid, name in sets.items() if norm(name) in by_name}
print(f"sets mapped: {len(mapping)} of {len(sets)}", flush=True)
rows = [r for r in db.execute("select id, set_id, number from cards where image_path is null") if r[1] in mapping]
print("images to fetch:", len(rows), flush=True)

def fetch(row):
    card_id, set_id, number = row
    num = number.lstrip("0") if number.isdigit() else number
    dest = Path("data/images") / set_id / f"{card_id}.webp"
    for attempt in range(3):
        try:
            r = client.get(f"https://images.pokemontcg.io/{mapping[set_id]}/{num or '0'}.png")
            if r.status_code == 404:
                return None
            r.raise_for_status()
            img = Image.open(io.BytesIO(r.content)).convert("RGB").resize((245, 337), Image.LANCZOS)
            dest.parent.mkdir(parents=True, exist_ok=True)
            img.save(dest, "WEBP", quality=80)
            return card_id, str(dest)
        except Exception:
            time.sleep(1 + attempt)
    return None

done = 0
with ThreadPoolExecutor(10) as pool:
    for i, result in enumerate(pool.map(fetch, rows), 1):
        if result:
            db.execute("update cards set image_path=? where id=?", (result[1], result[0])); done += 1
        if i % 2000 == 0:
            db.commit(); print(f"{i}/{len(rows)} tried, {done} saved", flush=True)
db.commit()
total, with_img = db.execute("select count(*), sum(image_path is not null) from cards").fetchone()
print(f"DONE cards={total} with_images={with_img}", flush=True)
