from __future__ import annotations

import asyncio
import re
import sys
from pathlib import Path
from typing import Optional

from app.config import settings
from app.services.download_manager import JobRecord, download_manager
from app.services.platform_detector import detect_platform
from app.services.video_extractor import _friendly_ytdlp_error, get_cached_title
from app.utils.security import sanitize_filename
from app.utils.subproc import run_command_capture, run_command_stream_lines
from app.utils.time_utils import format_hhmmss

PROGRESS_RE = re.compile(r"\[download\]\s+(\d+(?:\.\d+)?)%")


def _build_format_selector(quality: str, ext: str) -> str:
    height = None
    if quality and quality != "best":
        digits = "".join(ch for ch in quality if ch.isdigit())
        if digits:
            height = int(digits)

    if ext == "webm":
        if height:
            return f"bestvideo[height<={height}][ext=webm]+bestaudio[ext=webm]/bestvideo[height<={height}]+bestaudio/best[height<={height}]/best"
        return "bestvideo[ext=webm]+bestaudio[ext=webm]/bestvideo+bestaudio/best"

    if height:
        return (
            f"bestvideo[height<={height}][ext=mp4]+bestaudio[ext=m4a]/"
            f"best[height<={height}][ext=mp4]/"
            f"bestvideo[height<={height}]+bestaudio/"
            f"best[height<={height}]/best"
        )
    return "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/bestvideo+bestaudio/best"


async def _run_ytdlp_with_progress(
    cmd: list[str],
    job: JobRecord,
    platform_name: str,
    progress_start: float = 5.0,
    progress_end: float = 85.0,
) -> None:
    def _on_line(text: str) -> None:
        m = PROGRESS_RE.search(text)
        if m:
            pct = float(m.group(1))
            mapped = progress_start + (pct / 100.0) * (progress_end - progress_start)
            job.progress = min(progress_end, mapped)
            job.message = f"Downloading media ({pct:.0f}%)..."

    try:
        returncode, err_text = await run_command_stream_lines(
            cmd,
            timeout=settings.PROCESS_TIMEOUT_SECONDS,
            on_stdout_line=_on_line,
        )
    except asyncio.TimeoutError:
        raise RuntimeError("Processing timed out. Please try a shorter clip or lower resolution.")

    if returncode != 0:
        err_msg = _friendly_ytdlp_error(err_text, platform_name)
        raise RuntimeError(err_msg)


def _find_output_file(work_dir: Path, prefix: str = "output") -> Optional[Path]:
    candidates = [
        p for p in work_dir.iterdir()
        if p.is_file() and p.name.startswith(prefix) and not p.name.endswith(".part")
    ]
    if not candidates:
        candidates = [p for p in work_dir.iterdir() if p.is_file() and not p.name.endswith(".part")]
    if not candidates:
        return None
    candidates.sort(key=lambda p: p.stat().st_size, reverse=True)
    return candidates[0]


async def process_video_download(
    job: JobRecord,
    url: str,
    quality: str,
    ext: str,
    title: Optional[str] = None,
) -> None:
    adapter = detect_platform(url)
    job.status = "downloading"
    job.progress = 5.0
    job.message = f"Connecting to {adapter.name}..."

    output_template = str(job.work_dir / "output.%(ext)s")
    fmt_selector = _build_format_selector(quality, ext)

    def _progress_hook(d: dict) -> None:
        st = d.get("status")
        if st == "downloading":
            total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
            downloaded = d.get("downloaded_bytes") or 0
            if total > 0:
                pct = (downloaded / total) * 100.0
                job.progress = min(92.0, 5.0 + (pct / 100.0) * 87.0)
                job.message = f"Downloading media ({pct:.0f}%)..."
        elif st == "finished":
            job.status = "processing"
            job.progress = 94.0
            job.message = "Finalizing video..."

    def _download_in_process() -> None:
        import yt_dlp

        ydl_opts: dict = {
            "quiet": True,
            "no_warnings": True,
            "noplaylist": True,
            "format": fmt_selector,
            "merge_output_format": ext,
            "outtmpl": output_template,
            "max_filesize": settings.max_file_size_bytes,
            "concurrent_fragment_downloads": 12,
            "buffersize": 65536,
            "retries": 3,
            "fragment_retries": 3,
            "progress_hooks": [_progress_hook],
            "extractor_args": {
                "youtube": {
                    "player_client": ["android_vr", "tv", "web"],
                }
            },
        }
        if adapter.id == "youtube":
            ydl_opts["http_chunk_size"] = 10 * 1024 * 1024

        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            ydl.download([url])

    try:
        await asyncio.wait_for(
            asyncio.to_thread(_download_in_process),
            timeout=settings.PROCESS_TIMEOUT_SECONDS,
        )
    except asyncio.TimeoutError:
        raise RuntimeError("Processing timed out. Please try a shorter clip or lower resolution.")
    except Exception as exc:
        raise RuntimeError(_friendly_ytdlp_error(str(exc), adapter.name))

    out_file = _find_output_file(job.work_dir)
    if not out_file or not out_file.exists():
        raise RuntimeError("Download completed but output file was not created.")

    size = out_file.stat().st_size
    if size > settings.max_file_size_bytes:
        out_file.unlink(missing_ok=True)
        raise RuntimeError(f"Output file exceeds the {settings.MAX_FILE_SIZE_MB} MB limit.")

    resolved_title = (title or "").strip() or get_cached_title(url) or f"clipora_{quality}"
    download_manager.finalize_job(
        job,
        out_file,
        f"{sanitize_filename(resolved_title)}{out_file.suffix}",
        "Ready to download",
    )


async def _probe_duration(file_path: Path) -> Optional[float]:
    """Return media duration in seconds using ffprobe, or None if unavailable."""
    try:
        returncode, stdout, _ = await run_command_capture(
            [
                "ffprobe",
                "-v", "error",
                "-show_entries", "format=duration",
                "-of", "default=noprint_wrappers=1:nokey=1",
                str(file_path),
            ],
            timeout=15,
        )
        if returncode == 0:
            val = stdout.decode("utf-8", errors="ignore").strip()
            if val:
                return float(val)
    except Exception:
        pass
    return None


async def process_video_trim(
    job: JobRecord,
    url: str,
    start_time: float,
    end_time: float,
    quality: str,
    precise: bool,
    title: Optional[str] = None,
) -> None:
    adapter = detect_platform(url)
    job.status = "downloading"
    job.progress = 5.0
    job.message = "Fetching selected video segment..."

    start_str = format_hhmmss(start_time)
    end_str = format_hhmmss(end_time)
    clip_duration = end_time - start_time
    fmt_selector = _build_format_selector(quality, "mp4")

    section_file = job.work_dir / "section.mp4"
    used_partial = False

    # 1. Attempt partial section download via yt-dlp --download-sections
    try:
        cmd = [
            sys.executable,
            "-m",
            "yt_dlp",
            "--no-playlist",
            "--newline",
            "--no-warnings",
            "--concurrent-fragments",
            "4",
            "--extractor-args",
            "youtube:player_client=android_vr,tv,web",
            "--download-sections",
            f"*{start_str}-{end_str}",
            *(["--force-keyframes-at-cuts"] if precise else []),
            "-f",
            fmt_selector,
            "--merge-output-format",
            "mp4",
            "-o",
            str(job.work_dir / "section.%(ext)s"),
            *adapter.yt_dlp_extra_args(),
            url,
        ]
        await _run_ytdlp_with_progress(cmd, job, adapter.name, 5.0, 75.0)
        found = _find_output_file(job.work_dir, "section")
        if found and found.exists() and found.stat().st_size > 1024:
            # Verify partial download actually captured the requested duration
            probed = await _probe_duration(found)
            if probed is None or probed >= max(0.5, clip_duration - 0.75):
                section_file = found
                used_partial = True
            else:
                found.unlink(missing_ok=True)
    except Exception:
        used_partial = False

    # 2. Fallback: download full source and trim locally with FFmpeg
    if not used_partial:
        job.message = "Downloading source for exact trimming..."
        cmd_full = [
            sys.executable,
            "-m",
            "yt_dlp",
            "--no-playlist",
            "--newline",
            "--no-warnings",
            "--concurrent-fragments",
            "4",
            "--extractor-args",
            "youtube:player_client=android_vr,tv,web",
            "--max-filesize",
            f"{settings.MAX_FILE_SIZE_MB}M",
            "-f",
            fmt_selector,
            "--merge-output-format",
            "mp4",
            "-o",
            str(job.work_dir / "source.%(ext)s"),
            *adapter.yt_dlp_extra_args(),
            url,
        ]
        await _run_ytdlp_with_progress(cmd_full, job, adapter.name, 10.0, 70.0)
        found_full = _find_output_file(job.work_dir, "source")
        if not found_full:
            raise RuntimeError("Failed to retrieve source video for trimming.")
        section_file = found_full

    # 3. FFmpeg trim / finalize MP4
    job.status = "processing"
    job.progress = 80.0
    job.message = "Trimming clip with FFmpeg..."

    final_file = job.work_dir / "trimmed_output.mp4"
    if used_partial and not precise:
        ff_cmd = [
            "ffmpeg", "-y",
            "-i", str(section_file),
            "-t", f"{clip_duration:.3f}",
            "-c", "copy",
            "-movflags", "+faststart",
            str(final_file),
        ]
    elif used_partial and precise:
        ff_cmd = [
            "ffmpeg", "-y",
            "-i", str(section_file),
            "-t", f"{clip_duration:.3f}",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
            "-c:a", "aac", "-b:a", "192k",
            "-movflags", "+faststart",
            str(final_file),
        ]
    elif not precise:
        ff_cmd = [
            "ffmpeg", "-y",
            "-ss", f"{start_time:.3f}",
            "-i", str(section_file),
            "-t", f"{clip_duration:.3f}",
            "-c", "copy",
            "-avoid_negative_ts", "make_zero",
            "-movflags", "+faststart",
            str(final_file),
        ]
    else:
        ff_cmd = [
            "ffmpeg", "-y",
            "-ss", f"{start_time:.3f}",
            "-i", str(section_file),
            "-t", f"{clip_duration:.3f}",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
            "-c:a", "aac", "-b:a", "192k",
            "-avoid_negative_ts", "make_zero",
            "-movflags", "+faststart",
            str(final_file),
        ]

    try:
        returncode, _, stderr = await run_command_capture(
            ff_cmd, timeout=settings.PROCESS_TIMEOUT_SECONDS
        )
    except asyncio.TimeoutError:
        raise RuntimeError("FFmpeg trimming timed out.")

    # Clean up intermediate file
    if section_file.exists() and section_file != final_file:
        section_file.unlink(missing_ok=True)

    if returncode != 0 or not final_file.exists():
        err = stderr.decode("utf-8", errors="ignore")
        raise RuntimeError(f"FFmpeg failed while trimming video: {err[-240:]}")

    resolved_title = (title or "").strip() or get_cached_title(url) or "clipora_trim"
    download_manager.finalize_job(
        job,
        final_file,
        f"{sanitize_filename(resolved_title)}_{int(start_time)}s-{int(end_time)}s.mp4",
        "Trimmed clip ready",
    )


async def process_video_conversion(
    job: JobRecord,
    input_path: Path,
    target_format: str,
    original_stem: str,
) -> None:
    job.status = "processing"
    job.progress = 25.0
    job.message = f"Converting media to {target_format.upper()}..."

    out_path = job.work_dir / f"converted.{target_format}"
    if target_format == "mp4":
        cmd = [
            "ffmpeg", "-y", "-i", str(input_path),
            "-c:v", "libx264", "-preset", "fast", "-crf", "23",
            "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
            str(out_path),
        ]
    elif target_format == "webm":
        cmd = [
            "ffmpeg", "-y", "-i", str(input_path),
            "-c:v", "libvpx-vp9", "-crf", "32", "-b:v", "0",
            "-c:a", "libopus", "-b:a", "128k",
            str(out_path),
        ]
    elif target_format == "mp3":
        cmd = [
            "ffmpeg", "-y", "-i", str(input_path),
            "-vn", "-c:a", "libmp3lame", "-b:a", "192k",
            str(out_path),
        ]
    else:  # wav
        cmd = [
            "ffmpeg", "-y", "-i", str(input_path),
            "-vn", "-c:a", "pcm_s16le",
            str(out_path),
        ]

    try:
        returncode, _, stderr = await run_command_capture(
            cmd, timeout=settings.PROCESS_TIMEOUT_SECONDS
        )
    except asyncio.TimeoutError:
        raise RuntimeError("Conversion timed out.")
    finally:
        input_path.unlink(missing_ok=True)

    if returncode != 0 or not out_path.exists():
        err = stderr.decode("utf-8", errors="ignore")
        raise RuntimeError(f"FFmpeg conversion failed: {err[-240:]}")

    download_manager.finalize_job(
        job,
        out_path,
        f"{sanitize_filename(original_stem)}.{target_format}",
        "Conversion complete",
    )

