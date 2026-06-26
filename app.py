"""
Manga Downloader — A minimalistic web UI for downloading manga from MangaDex.
Uses the MangaDex API v5 for search/metadata and mangadex-downloader CLI for downloads.
"""

import os
import json
import subprocess
import threading
import uuid
import time

import requests as http_requests
from flask import Flask, request, jsonify, send_from_directory, Response

# ---------------------------------------------------------------------------
# Config
# ---------------------------------------------------------------------------
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DOWNLOAD_DIR = os.path.join(BASE_DIR, "downloads")
STATIC_DIR = os.path.join(BASE_DIR, "static")
MANGADEX_API = "https://api.mangadex.org"

os.makedirs(DOWNLOAD_DIR, exist_ok=True)

app = Flask(__name__, static_folder=STATIC_DIR)

# ---------------------------------------------------------------------------
# In-memory task tracker  {task_id: {status, progress, manga, error, ...}}
# ---------------------------------------------------------------------------
tasks: dict[str, dict] = {}

# ---------------------------------------------------------------------------
# Routes — Static files
# ---------------------------------------------------------------------------

@app.route("/")
def index():
    return send_from_directory(STATIC_DIR, "index.html")


@app.route("/static/<path:path>")
def static_files(path):
    return send_from_directory(STATIC_DIR, path)


# ---------------------------------------------------------------------------
# Routes — MangaDex API proxy
# ---------------------------------------------------------------------------

@app.route("/api/search")
def search_manga():
    """Proxy search to MangaDex so the frontend avoids CORS issues."""
    title = request.args.get("title", "").strip()
    lang = request.args.get("lang", "en").strip()
    if not title:
        return jsonify({"data": []})

    params = {
        "title": title,
        "limit": 20,
        "includes[]": ["cover_art", "author"],
        "order[relevance]": "desc",
        "contentRating[]": ["safe", "suggestive", "erotica"],
        "availableTranslatedLanguage[]": [lang],
    }
    resp = http_requests.get(f"{MANGADEX_API}/manga", params=params, timeout=15)
    resp.raise_for_status()
    data = resp.json()

    results = []
    for manga in data.get("data", []):
        mid = manga["id"]
        attrs = manga["attributes"]

        # Get title in selected language, fallback to en, then ja-ro, then first available
        en_title = (
            attrs["title"].get(lang)
            or attrs["title"].get("en")
            or attrs["title"].get("ja-ro")
            or next(iter(attrs["title"].values()), "Unknown")
        )

        # Description in selected language, fallback to en
        desc = attrs.get("description", {}).get(lang) or attrs.get("description", {}).get("en", "")

        # Tags
        tags = [t["attributes"]["name"].get("en", "") for t in attrs.get("tags", [])]

        # Year / status
        year = attrs.get("year")
        status = attrs.get("status", "unknown")

        # Cover
        cover_file = None
        author_name = None
        for rel in manga.get("relationships", []):
            if rel["type"] == "cover_art" and "attributes" in rel:
                cover_file = rel["attributes"].get("fileName")
            if rel["type"] == "author" and "attributes" in rel:
                author_name = rel["attributes"].get("name")

        cover_url = None
        if cover_file:
            cover_url = f"/api/cover/{mid}/{cover_file}"

        results.append({
            "id": mid,
            "title": en_title,
            "description": desc[:300] + ("…" if len(desc) > 300 else ""),
            "cover": cover_url,
            "author": author_name,
            "year": year,
            "status": status,
            "tags": tags[:6],
        })

    return jsonify({"data": results, "total": data.get("total", 0)})


@app.route("/api/manga/<manga_id>")
def manga_detail(manga_id):
    """Get detailed info + chapter list for a specific manga."""
    lang = request.args.get("lang", "en").strip()

    # Manga info
    resp = http_requests.get(
        f"{MANGADEX_API}/manga/{manga_id}",
        params={"includes[]": ["cover_art", "author", "artist"]},
        timeout=15,
    )
    resp.raise_for_status()
    manga = resp.json()["data"]
    attrs = manga["attributes"]

    en_title = (
        attrs["title"].get(lang)
        or attrs["title"].get("en")
        or attrs["title"].get("ja-ro")
        or next(iter(attrs["title"].values()), "Unknown")
    )
    desc = attrs.get("description", {}).get(lang) or attrs.get("description", {}).get("en", "")

    cover_file = None
    author_name = None
    for rel in manga.get("relationships", []):
        if rel["type"] == "cover_art" and "attributes" in rel:
            cover_file = rel["attributes"].get("fileName")
        if rel["type"] == "author" and "attributes" in rel:
            author_name = rel["attributes"].get("name")

    cover_url = f"/api/cover/{manga_id}/{cover_file}" if cover_file else None

    # Chapter list (english, sorted)
    chapters = []
    offset = 0
    while True:
        ch_resp = http_requests.get(
            f"{MANGADEX_API}/manga/{manga_id}/feed",
            params={
                "translatedLanguage[]": [lang],
                "order[chapter]": "asc",
                "limit": 100,
                "offset": offset,
                "includes[]": ["scanlation_group"],
            },
            timeout=15,
        )
        ch_resp.raise_for_status()
        ch_data = ch_resp.json()
        for ch in ch_data.get("data", []):
            ch_attrs = ch["attributes"]
            group_name = None
            for rel in ch.get("relationships", []):
                if rel["type"] == "scanlation_group" and "attributes" in rel:
                    group_name = rel["attributes"].get("name")
            chapters.append({
                "id": ch["id"],
                "chapter": ch_attrs.get("chapter"),
                "title": ch_attrs.get("title", ""),
                "volume": ch_attrs.get("volume"),
                "pages": ch_attrs.get("pages"),
                "group": group_name,
            })
        if offset + 100 >= ch_data.get("total", 0):
            break
        offset += 100

    return jsonify({
        "id": manga_id,
        "title": en_title,
        "description": desc,
        "cover": cover_url,
        "author": author_name,
        "year": attrs.get("year"),
        "status": attrs.get("status"),
        "tags": [t["attributes"]["name"].get("en", "") for t in attrs.get("tags", [])][:10],
        "chapters": chapters,
    })


@app.route("/api/cover/<manga_id>/<filename>")
def proxy_cover(manga_id, filename):
    """Proxy cover images from MangaDex to avoid CORS / hotlink issues."""
    url = f"https://uploads.mangadex.org/covers/{manga_id}/{filename}.512.jpg"
    resp = http_requests.get(url, timeout=15, stream=True)
    return Response(
        resp.iter_content(chunk_size=4096),
        content_type=resp.headers.get("Content-Type", "image/jpeg"),
    )


# ---------------------------------------------------------------------------
# Routes — Download
# ---------------------------------------------------------------------------

def _run_download(task_id: str, manga_url: str, save_as: str,
                  language: str, start_ch: str | None, end_ch: str | None):
    """Background thread: runs mangadex-dl and updates task status."""
    task = tasks[task_id]
    task["status"] = "downloading"
    task["started_at"] = time.time()

    cmd = [
        "mangadex-dl", manga_url,
        "--save-as", save_as,
        "-d", DOWNLOAD_DIR,
        "--no-group-name",
        "--language", language,
    ]
    if start_ch:
        cmd += ["--start-chapter", start_ch]
    if end_ch:
        cmd += ["--end-chapter", end_ch]

    try:
        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
        )
        task["pid"] = proc.pid
        output_lines = []
        for line in proc.stdout:
            output_lines.append(line.rstrip())
            task["log"] = output_lines[-20:]  # keep last 20 lines
        proc.wait()
        if proc.returncode == 0:
            task["status"] = "completed"
        else:
            task["status"] = "error"
            task["error"] = f"Process exited with code {proc.returncode}"
    except FileNotFoundError:
        task["status"] = "error"
        task["error"] = "mangadex-dl not found. Install with: pip install mangadex-downloader"
    except Exception as e:
        task["status"] = "error"
        task["error"] = str(e)
    finally:
        task["finished_at"] = time.time()


@app.route("/api/download", methods=["POST"])
def start_download():
    """Start a manga download in a background thread."""
    body = request.json or {}
    manga_id = body.get("manga_id", "").strip()
    manga_title = body.get("manga_title", "Unknown")
    save_as = body.get("format", "cbz")
    language = body.get("language", "en")
    start_ch = body.get("start_chapter")
    end_ch = body.get("end_chapter")

    if not manga_id:
        return jsonify({"error": "manga_id is required"}), 400

    manga_url = f"https://mangadex.org/title/{manga_id}"
    task_id = str(uuid.uuid4())[:8]

    tasks[task_id] = {
        "id": task_id,
        "manga_id": manga_id,
        "manga_title": manga_title,
        "status": "queued",
        "log": [],
        "error": None,
        "format": save_as,
        "language": language,
    }

    thread = threading.Thread(
        target=_run_download,
        args=(task_id, manga_url, save_as, language, start_ch, end_ch),
        daemon=True,
    )
    thread.start()

    return jsonify({"task_id": task_id})


@app.route("/api/tasks")
def list_tasks():
    """List all download tasks."""
    return jsonify(list(tasks.values()))


@app.route("/api/tasks/<task_id>")
def task_status(task_id):
    """Get status of a single task."""
    task = tasks.get(task_id)
    if not task:
        return jsonify({"error": "Task not found"}), 404
    return jsonify(task)


@app.route("/api/downloads")
def list_downloads():
    """List downloaded files/folders."""
    items = []
    for entry in sorted(os.scandir(DOWNLOAD_DIR), key=lambda e: e.name):
        if entry.name.startswith("."):
            continue
        if entry.is_dir():
            size = sum(
                f.stat().st_size
                for f in os.scandir(entry.path)
                if f.is_file()
            )
            items.append({"name": entry.name, "type": "dir", "size": size})
        else:
            items.append({"name": entry.name, "type": "file", "size": entry.stat().st_size})
    return jsonify(items)


# ---------------------------------------------------------------------------
# Run
# ---------------------------------------------------------------------------
if __name__ == "__main__":
    print(f"📚 Manga Downloader running at http://localhost:5000")
    print(f"📂 Downloads saved to: {DOWNLOAD_DIR}")
    app.run(host="0.0.0.0", port=5000, debug=True)
