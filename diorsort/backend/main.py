import os
import hashlib
import platform
import shutil
import tempfile
import asyncio
import time
from pathlib import Path
from typing import AsyncGenerator, Optional

from fastapi import FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
import json

app = FastAPI(title="DiorSort API", version="2.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

def human_size(n: int) -> str:
    for unit in ("B", "KB", "MB", "GB", "TB"):
        if n < 1024:
            return f"{n:.1f} {unit}"
        n /= 1024
    return f"{n:.1f} PB"

def get_disk_info():
    try:
        total, used, free = shutil.disk_usage("/")
        return {"total": total, "used": used, "free": free,
                "total_hr": human_size(total), "used_hr": human_size(used),
                "free_hr": human_size(free),
                "used_pct": round(used / total * 100, 1)}
    except Exception:
        return {}

JUNK_PATTERNS = {
    "temp": [".tmp", ".temp", "~", ".swp", ".bak"],
    "log":  [".log", ".log.1", ".log.gz"],
    "cache": ["cache", "__pycache__", ".cache", "Cache"],
    "ds_store": [".DS_Store", "Thumbs.db", "desktop.ini"],
    "crash": [".dmp", ".crash", "crashlog"],
}

JUNK_DIRS = [
    tempfile.gettempdir(),
    os.path.expanduser("~/.cache"),
    os.path.expanduser("~/.local/share/Trash"),
    "/tmp",
    "/var/tmp",
]

def classify_file(path: Path) -> Optional[str]:
    name = path.name.lower()
    for cat, patterns in JUNK_PATTERNS.items():
        for p in patterns:
            if name.endswith(p.lower()) or p.lower() in name:
                return cat
    return None

def scan_directory(root: str, max_files: int = 2000):
    results = []
    seen_hashes: dict = {}
    count = 0
    try:
        for dirpath, dirnames, filenames in os.walk(root, followlinks=False, onerror=lambda e: None):
            dirnames[:] = [d for d in dirnames if not d.startswith(".git")]
            for fname in filenames:
                if count >= max_files:
                    return results
                fpath = Path(dirpath) / fname
                try:
                    stat = fpath.stat()
                    size = stat.st_size
                    cat = classify_file(fpath)
                    if cat is None and size < 10 * 1024 * 1024:
                        continue
                    entry = {
                        "name": fname,
                        "path": str(fpath),
                        "dir": dirpath,
                        "size": size,
                        "size_hr": human_size(size),
                        "category": cat or "large",
                        "mtime": stat.st_mtime,
                    }
                    if size > 0 and size < 100 * 1024 * 1024:
                        try:
                            h = hashlib.md5(fpath.read_bytes()[:65536]).hexdigest()
                            if h in seen_hashes:
                                entry["duplicate_of"] = seen_hashes[h]
                                entry["category"] = "duplicate"
                            else:
                                seen_hashes[h] = str(fpath)
                        except Exception:
                            pass
                    results.append(entry)
                    count += 1
                except (PermissionError, OSError):
                    continue
    except (PermissionError, OSError):
        pass
    return results

@app.get("/api/disk")
def disk_info():
    return get_disk_info()

@app.get("/api/system")
def system_info():
    return {
        "os": platform.system(),
        "os_version": platform.version()[:60],
        "machine": platform.machine(),
        "python": platform.python_version(),
        "hostname": platform.node(),
        "temp_dir": tempfile.gettempdir(),
    }

@app.get("/api/scan/stream")
async def scan_stream(root: str = Query(default="~")):
    scan_root = os.path.expanduser(root)
    if not os.path.isdir(scan_root):
        scan_root = os.path.expanduser("~")

    async def generate() -> AsyncGenerator[str, None]:
        def sse(event: str, data: dict) -> str:
            return f"event: {event}\ndata: {json.dumps(data)}\n\n"

        phases = [
            "Indexing file system",
            "Scanning temp directories",
            "Finding duplicate files",
            "Analyzing app caches",
            "Checking log files",
            "Scoring & categorizing",
        ]
        for i, phase in enumerate(phases):
            yield sse("phase", {"phase": i, "name": phase, "pct": round((i / len(phases)) * 80)})
            await asyncio.sleep(0.4)

        yield sse("phase", {"phase": len(phases), "name": "Building results", "pct": 85})
        loop = asyncio.get_event_loop()
        files = await loop.run_in_executor(None, scan_directory, scan_root)
        yield sse("phase", {"phase": len(phases) + 1, "name": "Complete", "pct": 100})

        total_junk = sum(f["size"] for f in files)
        cats: dict = {}
        for f in files:
            c = f["category"]
            if c not in cats:
                cats[c] = {"count": 0, "size": 0}
            cats[c]["count"] += 1
            cats[c]["size"] += f["size"]

        yield sse("summary", {
            "total_files": len(files),
            "total_size": total_junk,
            "total_size_hr": human_size(total_junk),
            "categories": {k: {**v, "size_hr": human_size(v["size"])} for k, v in cats.items()},
        })

        batch = []
        for f in sorted(files, key=lambda x: x["size"], reverse=True):
            batch.append(f)
            if len(batch) >= 20:
                yield sse("files", {"items": batch})
                batch = []
                await asyncio.sleep(0.01)
        if batch:
            yield sse("files", {"items": batch})

        yield sse("done", {"ts": time.time()})

    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )

@app.delete("/api/files")
async def delete_files(paths: list[str]):
    results = []
    freed = 0
    for p in paths:
        try:
            fp = Path(p)
            size = fp.stat().st_size
            fp.unlink(missing_ok=True)
            freed += size
            results.append({"path": p, "ok": True, "size": size})
        except Exception as e:
            results.append({"path": p, "ok": False, "error": str(e)})
    return {"freed": freed, "freed_hr": human_size(freed), "results": results}

@app.get("/api/scan/junk-dirs")
def junk_dir_sizes():
    out = []
    for d in JUNK_DIRS:
        if os.path.isdir(d):
            try:
                total = sum(
                    f.stat().st_size
                    for f in Path(d).rglob("*")
                    if f.is_file()
                )
                out.append({"dir": d, "size": total, "size_hr": human_size(total)})
            except Exception:
                out.append({"dir": d, "size": 0, "size_hr": "0 B"})
    return out

FRONTEND_DIST = Path(__file__).parent.parent / "frontend" / "dist"
if FRONTEND_DIST.exists():
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIST), html=True), name="static")
