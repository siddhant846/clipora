from __future__ import annotations

from typing import Optional
from fastapi import HTTPException, status


def validate_trim_range(
    start_time: float,
    end_time: float,
    duration: Optional[float] = None,
    max_duration: Optional[float] = None,
) -> float:
    """Validate start/end trim timestamps and return selected clip duration."""
    if start_time < 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Start time cannot be negative.",
        )
    if end_time <= start_time:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="End time must be greater than start time.",
        )
    clip_duration = end_time - start_time
    if clip_duration < 0.5:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Selected clip must be at least 0.5 seconds long.",
        )
    if duration is not None and end_time > duration + 1.0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="End time exceeds the video duration.",
        )
    if max_duration is not None and clip_duration > max_duration:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Selected clip exceeds the maximum allowed duration ({int(max_duration)}s).",
        )
    return clip_duration


def format_hhmmss(seconds: float) -> str:
    """Format seconds as HH:MM:SS.mmm for FFmpeg/yt-dlp."""
    total_ms = int(round(seconds * 1000))
    ms = total_ms % 1000
    total_s = total_ms // 1000
    s = total_s % 60
    total_m = total_s // 60
    m = total_m % 60
    h = total_m // 60
    return f"{h:02d}:{m:02d}:{s:02d}.{ms:03d}"

