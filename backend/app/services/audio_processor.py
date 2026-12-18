from __future__ import annotations

import sys

from app.config import settings
from app.services.download_manager import JobRecord, download_manager
from app.services.platform_detector import detect_platform
from app.services.video_extractor import get_cached_title
from app.services.video_processor import _find_output_file, _run_ytdlp_with_progress
from app.utils.security import sanitize_filename


async def process_audio_extraction(
    job: JobRecord,
    url: str,
    audio_format: str,
    bitrate: str,
    title: str | None = None,
) -> None:
    adapter = detect_platform(url)
    job.status = "downloading"
    job.progress = 5.0
    job.message = f"Extracting audio from {adapter.name}..."

    output_template = str(job.work_dir / "audio_output.%(ext)s")
    cmd = [
        sys.executable,
        "-m",
        "yt_dlp",
        "--no-playlist",
        "--newline",
        "--no-warnings",
        "--max-filesize",
        f"{settings.MAX_FILE_SIZE_MB}M",
        "-x",
        "--audio-format",
        audio_format,
        "--audio-quality",
        f"{bitrate}K" if audio_format == "mp3" else "0",
        "-o",
        output_template,
        *adapter.yt_dlp_extra_args(),
        url,
    ]

    await _run_ytdlp_with_progress(cmd, job, adapter.name, 5.0, 95.0)

    out_file = _find_output_file(job.work_dir, "audio_output")
    if not out_file or not out_file.exists():
        raise RuntimeError("Audio extraction finished but no output file was produced.")

    resolved_title = (title or "").strip() or get_cached_title(url) or "clipora_audio"
    download_manager.finalize_job(
        job,
        out_file,
        f"{sanitize_filename(resolved_title)}.{audio_format}",
        "Audio ready to download",
    )

