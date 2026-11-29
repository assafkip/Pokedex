# Running it on the Mac Mini and using it from the phone

Nothing here has been run on your Mac yet. Treat it as a checklist to verify, step by step.

## 1. Install

Requires Python 3.13+ and Node 22+ (Node only to build the web app).

```bash
python3.13 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

# Image encoder published by the pokeum project (about 85 MB, Apache-2.0)
curl -L --create-dirs -o data/models/dinov2s-ft-v1.onnx \
  https://github.com/TBLgGamin/pokeum/releases/latest/download/dinov2s-ft-v1.onnx

python main.py sync          # card catalogue + reference images from TCGdex (about 2 GB)
python main.py index build   # fingerprints; the upstream author reports ~22 minutes

cd frontend && npm ci && npm run build && cd ..
cp .env.example .env         # set API_TOKEN to a long random string
python main.py serve         # http://127.0.0.1:8000
```

If `sync` reports `0 image(s)`, the TCGdex image CDN was unavailable; run it again later.
Recognition does not work until images are synced and the index is built.

## 2. Phone access over HTTPS, without exposing anything publicly

Browsers only allow the camera on HTTPS. Use Tailscale so only your own devices can connect:

1. Install Tailscale on the Mac Mini and on the Android phone; sign both into the same account.
2. Enable HTTPS certificates for the tailnet in the Tailscale admin console.
3. On the Mac: `tailscale serve --bg 8000`
4. On the phone, open the `https://<mac-name>.<tailnet>.ts.net` address it prints, enter the API
   token when asked, then use Chrome's menu → "Add to Home screen".

Keep `API_HOST=127.0.0.1`. Do not use `tailscale funnel` or port forwarding: those publish the
service to the internet.

## 3. Keep it running

Create `~/Library/LaunchAgents/local.pokedex.plist` that runs
`/path/to/.venv/bin/python main.py serve` with `WorkingDirectory` set to the project folder and
`RunAtLoad` / `KeepAlive` true, then `launchctl load` it.

## 4. Backup and restore

Your data is one file, `data/user.db` (collection, verified sales, price cache). Everything else
under `data/` can be rebuilt.

```bash
sqlite3 data/user.db ".backup 'backups/user-$(date +%F).db'"   # safe while the app runs
```

Restore: stop the service, copy a backup over `data/user.db`, start the service.
The Collection screen's "Export CSV" is a second, human-readable copy.
