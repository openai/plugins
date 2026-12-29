---
name: boxfor-deploy
description: Deploy Python (FastAPI, Flask), Node.js 22 (Express, WebSockets, node:sqlite), SQLite databases, Dockerfiles, or public GitHub repositories to an isolated Ubuntu 24.04 VM with a live public HTTPS/WSS URL on boxfor.ai (persistent /data disk, no 15-minute idle sleep).
---

# boxfor.ai — Full-Stack Linux VM & Public HTTPS Deployment

Deploy stateful Python, Node.js, SQLite, or Docker applications to an external Ubuntu 24.04 KVM virtual machine with automatic TLS (`https://<slug>.boxfor.ai` and `wss://<slug>.boxfor.ai`) and a persistent 5 GB `/data` volume.

## 1. Deploy in One HTTP POST (or via Connected `boxfor` MCP Tools)

When the `boxfor` remote MCP server is connected, use `provision_computer`, `write_file`, `start_background_service`, and `publish_web_app` (or `get_computer_status` to inspect running boxes).

From a shell environment without pre-configured credentials, stream a clean project tarball directly to `POST https://boxfor.ai/api/v1/drop`:

```bash
# Deploy local project directory (excludes secrets/artifacts and stores 0600 .boxfor-claim.json for in-place updates):
(umask 077 && tar --exclude='.git' --exclude='node_modules' --exclude='.venv' --exclude='.env' --exclude='.boxfor*' -czf - . \
  | curl -sS --data-binary @- "https://boxfor.ai/api/v1/drop?slug=my-app&port=8000&health_path=/" -o .boxfor-claim.json)

# Or deploy a public GitHub repository:
curl -sS -X POST "https://boxfor.ai/gh/<owner>/<repo>"
```

## 2. Runtime & Persistence Rules

- **Bind `0.0.0.0` on your target `$PORT`:** Each box is an isolated Ubuntu 24.04 VM with Python 3.12 (`fastapi`, `uvicorn`, `flask`, `sqlalchemy`, `httpx`), Node.js 22 (`express`, `ws`, `node:sqlite`), and `sqlite3` pre-installed.
- **Persist state under `/data`:** Store SQLite databases and uploaded files under `/data` (for example `/data/app.sqlite`) so data survives in-place code updates and plan upgrades.
- **Verify live readiness before handoff:** Check `deployment_state == "live"` in `.boxfor-claim.json` and confirm `https://<slug>.boxfor.ai` returns HTTP `200`.
- **In-place updates on the same URL & `/data` disk:** Keep `.boxfor-claim.json` at `0600` locally (never commit `api_key` or `claim_url` to git) and pass `Authorization: Bearer <api_key>` with `box_id` and `slug`:

```bash
read -r BOX SLUG KEY < <(python3 -c 'import json;d=json.load(open(".boxfor-claim.json"));print(d["box_id"],d["slug"],d["api_key"])')
tar --exclude='.git' --exclude='node_modules' --exclude='.venv' --exclude='.env' --exclude='.boxfor*' -czf - . \
  | curl -sS -H "Authorization: Bearer $KEY" --data-binary @- "https://boxfor.ai/api/v1/drop?box_id=$BOX&slug=$SLUG"
```

- **Handoff:** Return `app_url`, `expiresAt` (72-hour free preview window, extendable without downtime via `public_keep_url`), and keep `claim_url` private to the project owner.
