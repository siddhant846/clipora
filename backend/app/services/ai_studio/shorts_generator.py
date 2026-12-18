from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any, Dict, List, Optional

from app.config import settings
from app.services.ai_studio.captions import build_ass_subtitles
from app.services.ai_studio.face_tracker import (
    build_ffmpeg_dynamic_cx_expr,
    track_faces_timeline,
)
from app.services.download_manager import JobRecord, download_manager
from app.utils.subproc import run_command_capture


def _track_speaker_center_x(
    video_path: Path,
    start_time: float,
    end_time: float,
) -> float:
    """Sample frames using OpenCV (Haar Cascade if available, else motion-centroid tracking) to find horizontal speaker center (0..1)."""
    try:
        import cv2
        import numpy as np
    except ImportError:
        return 0.5

    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        return 0.5

    cascade_cls = getattr(cv2, "CascadeClassifier", None) or getattr(
        getattr(cv2, "objdetect", None), "CascadeClassifier", None
    )
    face_cascade = None
    if cascade_cls is not None and hasattr(cv2, "data"):
        cascade_path = cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
        candidate = cascade_cls(cascade_path)
        if not candidate.empty():
            face_cascade = candidate

    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    width = cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 1920.0
    step_sec = 0.75
    centers: List[float] = []
    prev_gray = None

    t = start_time
    while t <= end_time and len(centers) < 30:
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(t * fps))
        ok, frame = cap.read()
        if not ok or frame is None:
            t += step_sec
            continue

        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        if face_cascade is not None:
            faces = face_cascade.detectMultiScale(
                gray, scaleFactor=1.15, minNeighbors=5, minSize=(48, 48)
            )
            if len(faces) > 0:
                x, _y, w, _h = max(faces, key=lambda f: f[2] * f[3])
                cx = (x + w / 2.0) / width
                centers.append(max(0.15, min(0.85, cx)))
        elif prev_gray is not None:
            diff = cv2.absdiff(prev_gray, gray)
            col_energy = diff.mean(axis=0)
            total_energy = float(col_energy.sum())
            if total_energy > 1e-3:
                xs = np.arange(len(col_energy), dtype=np.float64)
                cx = float((xs * col_energy).sum() / total_energy) / width
                centers.append(max(0.15, min(0.85, cx)))

        prev_gray = gray
        t += step_sec

    cap.release()
    if not centers:
        return 0.5

    # Exponential moving average to smooth camera position
    ema = centers[0]
    for c in centers[1:]:
        ema = 0.65 * ema + 0.35 * c
    return round(ema, 3)


def _escape_ffmpeg_filter_path(path: Path) -> str:
    """Escape Windows drive colons and backslashes for FFmpeg ass= filter."""
    s = str(path).replace("\\", "/")
    s = s.replace(":", "\\:")
    return s


async def process_viral_short(
    job: JobRecord,
    source_video: Path,
    start_time: float,
    end_time: float,
    layout: str,
    captions_enabled: bool,
    caption_style: str,
    animation_mode: str,
    emphasize_keywords: bool,
    font_family: str,
    primary_color: str,
    highlight_color: str,
    position: str,
    words: List[Dict[str, Any]],
    transcript: str,
    clip_title: str,
    face_tracking_enabled: bool = True,
    manual_focus_x: Optional[float] = None,
    face_keyframes: Optional[List[Dict[str, Any]]] = None,
) -> None:
    clip_duration = max(1.0, end_time - start_time)
    job.status = "processing"
    job.progress = 15.0

    if not face_tracking_enabled and manual_focus_x is not None:
        cx_expr = f"{max(0.1, min(0.9, manual_focus_x)):.3f}"
    elif face_keyframes and len(face_keyframes) > 0:
        cx_expr = build_ffmpeg_dynamic_cx_expr(face_keyframes)
    else:
        job.message = "Tracking speaker face with OpenCV YuNet..."
        track_res = await asyncio.to_thread(
            track_faces_timeline, source_video, start_time, end_time
        )
        cx_expr = build_ffmpeg_dynamic_cx_expr(track_res["keyframes"])

    ass_filter = ""
    if captions_enabled and (words or transcript.strip()):
        job.progress = 35.0
        job.message = "Generating AI animated captions..."
        ass_path = job.work_dir / "captions.ass"
        build_ass_subtitles(
            words=words,
            clip_start=start_time,
            output_path=ass_path,
            style=caption_style,
            animation_mode=animation_mode,
            emphasize_keywords=emphasize_keywords,
            font_family=font_family,
            primary_color=primary_color,
            highlight_color=highlight_color,
            position=position,
            fallback_text=transcript,
            clip_duration=clip_duration,
        )
        escaped = _escape_ffmpeg_filter_path(ass_path)
        ass_filter = f",ass='{escaped}'"

    job.progress = 50.0
    job.message = "Rendering 9:16 vertical Short with FFmpeg..."

    # Build 1080x1920 filtergraph for the selected layout
    if layout == "split_blur":
        vf = (
            "[0:v]split=2[bg][fg];"
            "[bg]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=25:5[bg_blur];"
            "[fg]scale=1080:-2[fg_scaled];"
            f"[bg_blur][fg_scaled]overlay=(W-w)/2:(H-h)/2{ass_filter}[outv]"
        )
    elif layout == "pip_speaker":
        vf = (
            "[0:v]split=2[top][bot];"
            "[top]scale=1080:960:force_original_aspect_ratio=decrease,pad=1080:960:(ow-iw)/2:(oh-ih)/2:black[top_pad];"
            f"[bot]crop='min(iw,ih*9/8)':ih:'max(0,min(iw-min(iw,ih*9/8),iw*({cx_expr})-min(iw,ih*9/8)/2))':0,scale=1080:960:force_original_aspect_ratio=increase,crop=1080:960[bot_crop];"
            f"[top_pad][bot_crop]vstack=inputs=2{ass_filter}[outv]"
        )
    else:  # auto_reframe
        vf = (
            f"[0:v]crop='min(iw,ih*9/16)':ih:'max(0,min(iw-min(iw,ih*9/16),iw*({cx_expr})-min(iw,ih*9/16)/2))':0,"
            f"scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920{ass_filter}[outv]"
        )

    out_path = job.work_dir / "viral_short.mp4"
    cmd = [
        "ffmpeg", "-y",
        "-ss", f"{start_time:.3f}",
        "-i", str(source_video),
        "-t", f"{clip_duration:.3f}",
        "-filter_complex", vf,
        "-map", "[outv]",
        "-map", "0:a?",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "21",
        "-c:a", "aac", "-b:a", "192k",
        "-movflags", "+faststart",
        str(out_path),
    ]

    try:
        rc, _, stderr = await run_command_capture(
            cmd, timeout=settings.PROCESS_TIMEOUT_SECONDS
        )
    except asyncio.TimeoutError:
        raise RuntimeError("Shorts rendering timed out.")

    if rc != 0 or not out_path.exists():
        err = stderr.decode("utf-8", errors="ignore")
        raise RuntimeError(f"FFmpeg Shorts rendering failed: {err[-280:]}")

    from app.utils.security import sanitize_filename

    safe_stem = sanitize_filename(clip_title or "clipora_short", max_len=50)
    download_manager.finalize_job(
        job,
        out_path,
        f"{safe_stem}_short.mp4",
        "Vertical 9:16 Short ready",
    )
