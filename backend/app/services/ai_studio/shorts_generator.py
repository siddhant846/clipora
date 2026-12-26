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


def _escape_ffmpeg_filter_path(path: Path) -> str:
    """Escape Windows drive colons and backslashes for FFmpeg ass= filter."""
    s = str(path).replace("\\", "/")
    s = s.replace(":", "\\:")
    return s


def _escape_drawtext(text: str) -> str:
    """Escape special characters for FFmpeg drawtext filter."""
    cleaned = " ".join((text or "").replace("\r", " ").replace("\n", " ").split())
    cleaned = cleaned.replace("\\", "\\\\")
    cleaned = cleaned.replace(":", "\\:")
    cleaned = cleaned.replace("'", "\\'")
    cleaned = cleaned.replace("%", "\\%")
    return cleaned[:64]


def extract_best_cover_frame(
    video_path: Path,
    start_time: float,
    end_time: float,
    output_path: Path,
    focus_x: float = 0.5,
) -> Path:
    """Extract the sharpest, well-exposed 9:16 (1080x1920) cover frame from the clip.

    Inspired by zhouxiaoka/autoclip cover.py (1080x1920 vertical cover).
    """
    try:
        import cv2
    except ImportError as exc:
        raise RuntimeError("OpenCV is required for cover frame extraction.") from exc

    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        raise RuntimeError("Could not open video for cover extraction.")

    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    duration = max(0.5, end_time - start_time)
    num_samples = 10
    step = duration / max(1, num_samples)

    best_frame = None
    best_score = -1.0

    for i in range(num_samples):
        t = start_time + min(duration - 0.1, i * step + step * 0.35)
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(max(0.0, t) * fps))
        ok, frame = cap.read()
        if not ok or frame is None:
            continue

        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        sharpness = float(cv2.Laplacian(gray, cv2.CV_64F).var())
        mean_luma = float(gray.mean())
        # Penalize overly dark or blown-out frames
        exposure_factor = 1.0
        if mean_luma < 35:
            exposure_factor = max(0.25, mean_luma / 35.0)
        elif mean_luma > 225:
            exposure_factor = max(0.25, (255.0 - mean_luma) / 30.0)

        score = sharpness * exposure_factor
        if score > best_score:
            best_score = score
            best_frame = frame

    cap.release()
    if best_frame is None:
        raise RuntimeError("Could not read frames from video for cover export.")

    h, w = best_frame.shape[:2]
    crop_w = int(min(w, round(h * 9.0 / 16.0)))
    cx = max(0.1, min(0.9, float(focus_x)))
    x0 = int(round(w * cx - crop_w / 2.0))
    x0 = max(0, min(w - crop_w, x0))
    cropped = best_frame[:, x0 : x0 + crop_w]
    resized = cv2.resize(cropped, (1080, 1920), interpolation=cv2.INTER_CUBIC)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(output_path), resized, [int(cv2.IMWRITE_JPEG_QUALITY), 92])
    return output_path


def _build_hook_banner_filter(hook_title: str) -> str:
    """Create a subtle 3-second top hook title pill overlay using FFmpeg drawtext."""
    safe = _escape_drawtext(hook_title)
    if not safe:
        return ""
    return (
        f",drawtext=text='{safe}'"
        ":fontcolor=white:fontsize=46"
        ":box=1:boxcolor=black@0.68:boxborderw=22"
        ":x=(w-text_w)/2:y=110"
        ":enable='between(t,0,3)'"
    )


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
    audio_mastering: bool = True,
    hook_banner_enabled: bool = False,
    hook_banner_text: Optional[str] = None,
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

    hook_filter = (
        _build_hook_banner_filter(hook_banner_text or clip_title)
        if hook_banner_enabled
        else ""
    )

    job.progress = 50.0
    job.message = "Rendering pro 9:16 Short with FFmpeg..."

    def _build_vf(extra_hook: str) -> str:
        if layout == "split_blur":
            return (
                "[0:v]split=2[bg][fg];"
                "[bg]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=25:5[bg_blur];"
                "[fg]scale=1080:-2[fg_scaled];"
                f"[bg_blur][fg_scaled]overlay=(W-w)/2:(H-h)/2{ass_filter}{extra_hook}[outv]"
            )
        if layout == "pip_speaker":
            return (
                "[0:v]split=2[top][bot];"
                "[top]scale=1080:960:force_original_aspect_ratio=decrease,pad=1080:960:(ow-iw)/2:(oh-ih)/2:black[top_pad];"
                f"[bot]crop='min(iw,ih*9/8)':ih:'max(0,min(iw-min(iw,ih*9/8),iw*({cx_expr})-min(iw,ih*9/8)/2))':0,scale=1080:960:force_original_aspect_ratio=increase,crop=1080:960[bot_crop];"
                f"[top_pad][bot_crop]vstack=inputs=2{ass_filter}{extra_hook}[outv]"
            )
        return (
            f"[0:v]crop='min(iw,ih*9/16)':ih:'max(0,min(iw-min(iw,ih*9/16),iw*({cx_expr})-min(iw,ih*9/16)/2))':0,"
            f"scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920{ass_filter}{extra_hook}[outv]"
        )

    out_path = job.work_dir / "viral_short.mp4"

    def _build_cmd(vf: str) -> List[str]:
        cmd = [
            "ffmpeg", "-y",
            "-ss", f"{start_time:.3f}",
            "-i", str(source_video),
            "-t", f"{clip_duration:.3f}",
            "-filter_complex", vf,
            "-map", "[outv]",
            "-map", "0:a?",
        ]
        if audio_mastering:
            # Broadcast -14 LUFS loudness for YouTube Shorts / Reels / TikTok
            cmd += ["-af", "highpass=f=80,loudnorm=I=-14:TP=-1.5:LRA=11"]
        cmd += [
            "-c:v", "libx264", "-preset", "fast", "-crf", "19",
            "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "192k",
            "-movflags", "+faststart",
            str(out_path),
        ]
        return cmd

    try:
        rc, _, stderr = await run_command_capture(
            _build_cmd(_build_vf(hook_filter)),
            timeout=settings.PROCESS_TIMEOUT_SECONDS,
        )
        # Graceful retry without drawtext hook banner if system FFmpeg lacks libfreetype
        if rc != 0 and hook_filter:
            rc, _, stderr = await run_command_capture(
                _build_cmd(_build_vf("")),
                timeout=settings.PROCESS_TIMEOUT_SECONDS,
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
        "Pro 9:16 Short ready",
    )
