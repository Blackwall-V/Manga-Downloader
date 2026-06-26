# 📚 Manga Downloader

A minimalistic web UI for searching and downloading manga from **MangaDex**.

Uses the [MangaDex API v5](https://api.mangadex.org/docs) for search & metadata, and [`mangadex-downloader`](https://github.com/mansuf/mangadex-downloader) for the actual downloads.

## Quick Start

```bash
# 1. Create & activate virtual environment
python3 -m venv .venv
source .venv/bin/activate

# 2. Install dependencies
pip install -r requirements.txt

# 3. Run the server
python app.py
```

Open **http://localhost:5000** in your browser.

## Features

- 🔍 **Search** — Search MangaDex by title with instant results
- 📖 **Browse** — View manga details, tags, chapters, and cover art
- ⬇️ **Download** — Download in CBZ, PDF, or raw image formats
- 📊 **Track** — Monitor active downloads with live status & logs
- 🌙 **Dark theme** — Easy on the eyes, minimalistic design

## Download Formats

| Format     | Description                     |
|------------|---------------------------------|
| `cbz`      | Comic Book Archive (recommended)|
| `pdf`      | PDF document                    |
| `raw`      | Raw images per chapter          |
| `raw-single`| All images in one folder       |

## Project Structure

```
Manga-Downloader/
├── app.py              # Flask backend
├── requirements.txt    # Python dependencies
├── downloads/          # Downloaded manga (auto-created)
└── static/
    ├── index.html      # Single-page app
    ├── style.css       # Dark theme styles
    └── app.js          # Client-side logic
```

## Keyboard Shortcuts

- `/` — Focus search bar
- `Esc` — Close modal
