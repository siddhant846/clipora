# Clipora — All-in-One Social Media Video Downloader & Trimmer

**Clipora** is a full-stack web application for analyzing, trimming, converting, and downloading publicly accessible videos and audio from supported platforms. Built with a modern dark-mode SaaS interface, FastAPI backend, `yt-dlp` extraction engine, and `FFmpeg` media processing.

---

## Features

- **Smart URL Analyzer**: Paste any public video URL to automatically detect the platform, extract metadata, thumbnails, and only genuinely available resolutions (360p–2160p when available).
- **Interactive Video Trimmer**: Preview the video in-browser, drag start/end timeline handles or type exact timestamps, loop-preview your selected clip, and export only the selected duration using `yt-dlp --download-sections` + `FFmpeg` (fast stream-copy or frame-accurate re-encode).
- **Audio Extraction**: Extract clean `MP3` (128/192/320 kbps) or `WAV` audio tracks.
- **Thumbnail Downloader**: Download high-resolution video thumbnails in one click.
- **Batch Download Queue**: Queue up to 5 URLs with individual progress tracking.
- **Video Converter**: Upload local video files and convert them to `MP4`, `WebM`, `MP3`, or `WAV`.
- **Local Download History**: Optional browser-only history stored in `localStorage`—no account required.
- **Security & Resource Controls**: SSRF protection (blocks local/private/reserved IPs), URL validation, rate limiting, concurrency limits, file-size/duration caps, and automatic temporary file cleanup.

---

## Technology Stack

- **Frontend**: React, TypeScript, Vite, Tailwind CSS, Framer Motion, Lucide React
- **Backend**: Python 3.11+, FastAPI, Pydantic v2, Uvicorn, HTTPX
- **Media Processing**: `FFmpeg`, `yt-dlp`

---

## Prerequisites

1. **Python 3.11+**
2. **Node.js 20+** and **npm**
3. **FFmpeg** installed and available on your system `PATH`:
   - **Windows**: `winget install Gyan.FFmpeg` (or download from [gyan.dev](https://www.gyan.dev/ffmpeg/builds/) and add `bin/` to `PATH`)
   - **macOS**: `brew install ffmpeg`
   - **Linux (Ubuntu/Debian)**: `sudo apt update && sudo apt install ffmpeg`

Verify FFmpeg is available:
```bash
ffmpeg -version
```

---

## Setup & Startup Instructions

### 1. Backend Setup

```bash
cd backend
python -m venv .venv

# Windows (PowerShell)
.venv\Scripts\Activate.ps1
# macOS / Linux
# source .venv/bin/activate

pip install -r requirements.txt
```

Copy `.env.example` to `.env` (optional, defaults are ready for local development):
```bash
cp .env.example .env
```

Start the FastAPI backend:
```bash
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

The API will be available at `http://localhost:8000` (health check: `GET /api/health`).

### 2. Frontend Setup

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` in your browser. Vite automatically proxies `/api/*` requests to `http://localhost:8000`.

---

## Environment Configuration (`backend/.env`)

| Variable | Default | Description |
| :--- | :--- | :--- |
| `ALLOWED_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Allowed CORS origins |
| `MAX_FILE_SIZE_MB` | `500` | Maximum download/upload file size in MB |
| `MAX_VIDEO_DURATION_SECONDS` | `3600` | Maximum supported video duration (seconds) |
| `MAX_CONCURRENT_JOBS` | `3` | Concurrent FFmpeg/yt-dlp processing jobs |
| `PROCESS_TIMEOUT_SECONDS` | `300` | Timeout per processing job |
| `TEMP_RETENTION_SECONDS` | `1800` | Seconds before temporary files are auto-deleted |
| `RATE_LIMIT_REQUESTS` | `30` | Max requests per IP per window |
| `RATE_LIMIT_WINDOW_SECONDS` | `60` | Rate limit window in seconds |

---

## Supported Platform Limitations

Clipora only processes **publicly accessible** content and never bypasses DRM, login walls, or paywalls.

- **Supported**: YouTube, Vimeo, Dailymotion, Reddit, X (Twitter)
- **Limited Support** *(public posts only; subject to platform rate limits or login walls)*: TikTok, Instagram, Facebook, Pinterest
- **Coming Soon** *(currently restricted by platform authentication/ephemeral access)*: LinkedIn, Snapchat

---

## Running Backend Tests

```bash
cd backend
.venv\Scripts\python.exe -m pytest -v
```

---

## Responsible Use Disclaimer

Clipora is intended solely for downloading and trimming publicly accessible media that you own, have permission to download, or are legally permitted to access.

