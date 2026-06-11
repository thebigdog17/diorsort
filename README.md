# DiorSort — Storage Engine v2.1

A fullstack deep file manager and storage cleaner. Scans your machine for heavy files, junk, duplicates, caches, and temp data — then lets you delete them.

**Stack:** Python (FastAPI) · React (Vite) · SSE streaming · Deployed on Render

---

## Project Structure

```
diorsort/
├── backend/
│   ├── main.py              # FastAPI app — scan, disk info, delete endpoints
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── App.jsx          # Full React UI
│   │   ├── main.jsx
│   │   └── index.css
│   ├── index.html
│   ├── package.json
│   └── vite.config.js
├── render.yaml              # Render deployment config
└── README.md
```

---

## Local Development

### 1. Backend

```bash
cd backend
python -m venv venv
source venv/bin/activate      # Windows: venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

API available at `http://localhost:8000`  
Swagger docs at `http://localhost:8000/docs`

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
```

App available at `http://localhost:5173`

The Vite dev server proxies `/api` requests to the backend automatically.

---

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/disk` | Disk usage (total, used, free) |
| GET | `/api/system` | OS, hostname, Python version |
| GET | `/api/scan/stream?root=~` | SSE stream — real-time scan progress + results |
| GET | `/api/scan/junk-dirs` | Size of known junk directories |
| DELETE | `/api/files` | Delete a list of file paths (JSON body) |

---

## Deploy to Render + GitHub

### Step 1 — Push to GitHub

```bash
git init
git add .
git commit -m "init: DiorSort fullstack v2.1"
gh repo create diorsort --public --source=. --push
# or: git remote add origin https://github.com/YOUR_USER/diorsort.git && git push -u origin main
```

### Step 2 — Deploy on Render

1. Go to [render.com](https://render.com) and sign in with GitHub
2. Click **New → Blueprint**
3. Connect your `diorsort` GitHub repo
4. Render will read `render.yaml` and create **two services** automatically:
   - `diorsort-api` — Python/FastAPI backend
   - `diorsort-frontend` — Static React frontend

5. After deploy, update the frontend env var:
   - In the `diorsort-frontend` service → **Environment**
   - Set `VITE_API_URL` = your actual backend URL (e.g. `https://diorsort-api.onrender.com`)
   - Redeploy frontend

### Step 3 — Verify

- Frontend: `https://diorsort-frontend.onrender.com`
- Backend health: `https://diorsort-api.onrender.com/docs`

---

## How It Works

1. **Disk Info** — reads live disk usage via Python's `shutil.disk_usage`
2. **Deep Scan** — walks the filesystem with `os.walk`, classifies files by extension/name patterns, computes MD5 hashes of file headers to detect duplicates, streams results via Server-Sent Events (SSE)
3. **Delete** — `Path.unlink()` on confirmed selections, returns bytes freed

### Junk categories detected
- `temp` — `.tmp`, `.swp`, `.bak` files
- `log` — `.log`, `.log.gz` files  
- `cache` — `__pycache__`, `.cache`, app cache directories
- `ds_store` — `.DS_Store`, `Thumbs.db`, `desktop.ini`
- `crash` — `.dmp`, `.crash` files
- `duplicate` — files with matching MD5 headers
- `large` — files over 50 MB with no other category

---

## Notes

- The backend scans the **server's** filesystem (Render's container). For scanning a user's local machine, a desktop client (Electron/Tauri) would be needed.
- On Render free tier, the service sleeps after 15 min inactivity. First request will be slow (~30s cold start).
- Max 2,000 files scanned per request to keep response times reasonable. Increase `max_files` in `main.py` for deeper scans.
