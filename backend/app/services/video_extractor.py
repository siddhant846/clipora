from __future__ import annotations

import asyncio
import time
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException, status

from app.config import settings
from app.models.schemas import AnalyzeResponse, QualityOption
from app.services.platform_detector import detect_platform
from app.utils.security import validate_url

# In-memory TTL cache for analyzed video metadata (10 minutes)
_ANALYZE_CACHE: Dict[str, Tuple[float, AnalyzeResponse]] = {}
_PROGRESSIVE_CACHE: Dict[str, Tuple[float, Dict[int, str]]] = {}
_ANALYZE_CACHE_TTL = 600.0


def get_cached_title(url: str) -> Optional[str]:
    cached = _ANALYZE_CACHE.get(url)
    if cached:
        return cached[1].title
    return None


def get_progressive_stream_url(url: str, quality: str) -> Optional[str]:
    entry = _PROGRESSIVE_CACHE.get(url)
    if not entry or (time.monotonic() - entry[0]) >= _ANALYZE_CACHE_TTL:
        return None
    by_h = entry[1]
    if not by_h:
        return None
    if quality == "best":
        best_h = max(by_h.keys())
        return by_h[best_h]
    digits = "".join(ch for ch in quality if ch.isdigit())
    if digits:
        req_h = int(digits)
        if req_h in by_h:
            return by_h[req_h]
    return None


def _friendly_ytdlp_error(stderr: str, platform_name: str) -> str:
    lower = (stderr or "").lower()
    if "not a bot" in lower or "confirm you" in lower:
        return (
            f"{platform_name} is requesting bot verification from this cloud server IP. "
            "Please try another video or run Clipora locally for unrestricted access."
        )
    if "unsupported url: https://www.pinterest.com" in lower or "unsupported url: http://www.pinterest.com" in lower:
        return (
            "This pin.it short link expired or redirected to the Pinterest homepage. "
            "Please open the Pin directly and copy the full pinterest.com/pin/... URL."
        )
    if "private" in lower or "sign in" in lower or "login" in lower or "cookies" in lower or "authentication" in lower:
        return (
            f"This {platform_name} video appears to be private or requires authentication. "
            "Clipora only processes publicly accessible videos."
        )
    if "drm" in lower or "widevine" in lower:
        return "This video is DRM-protected and cannot be downloaded."
    if "geo" in lower or "not available in your country" in lower:
        return "This video is restricted in the server's region and cannot be accessed."
    if "unsupported url" in lower:
        return f"The provided URL is not a supported video link on {platform_name}."
    if "video unavailable" in lower or "does not exist" in lower or "404" in lower:
        return "This video is unavailable or has been removed."
    if "429" in lower or "too many requests" in lower or "rate limit" in lower:
        return f"{platform_name} is temporarily rate-limiting requests. Please try again later."

    # Surface the concise yt-dlp ERROR line if present
    for line in reversed((stderr or "").splitlines()):
        if "error:" in line.lower():
            clean = line.split("ERROR:", 1)[-1].strip()
            if clean:
                return f"{platform_name} error: {clean[:180]}"

    return f"Unable to extract video from {platform_name}. Please verify the link is a public video."


def _pick_preview_url(formats: List[Dict[str, Any]]) -> Optional[str]:
    """Pick the best progressive MP4 stream (video+audio) for HTML5 preview."""
    progressive = [
        f
        for f in formats
        if f.get("url")
        and f.get("ext") == "mp4"
        and f.get("vcodec") not in (None, "none")
        and f.get("acodec") not in (None, "none")
        and str(f.get("protocol", "")).startswith("http")
    ]
    if progressive:
        # Prefer <= 720p for fast browser preview loading
        under_720 = [f for f in progressive if (f.get("height") or 0) <= 720]
        pool = under_720 or progressive
        pool.sort(key=lambda f: f.get("height") or 0, reverse=True)
        return pool[0].get("url")

    # Fallback: any http mp4 video stream
    any_mp4 = [
        f
        for f in formats
        if f.get("url")
        and f.get("ext") == "mp4"
        and f.get("vcodec") not in (None, "none")
        and str(f.get("protocol", "")).startswith("http")
    ]
    if any_mp4:
        under_720 = [f for f in any_mp4 if (f.get("height") or 0) <= 720]
        pool = under_720 or any_mp4
        pool.sort(key=lambda f: f.get("height") or 0, reverse=True)
        return pool[0].get("url")
    return None


def _extract_qualities(formats: List[Dict[str, Any]]) -> tuple[List[QualityOption], List[str], bool]:
    """Extract only genuinely available resolutions and formats."""
    by_height: Dict[int, Dict[str, Any]] = {}
    all_exts = set()
    audio_available = False

    for f in formats:
        vcodec = f.get("vcodec")
        acodec = f.get("acodec")
        ext = (f.get("ext") or "").lower()
        height = f.get("height")

        if acodec and acodec != "none":
            audio_available = True

        if vcodec and vcodec != "none" and isinstance(height, int) and height >= 144:
            if ext in ("mp4", "webm"):
                all_exts.add(ext)
            entry = by_height.setdefault(height, {"exts": set(), "filesize": None})
            if ext in ("mp4", "webm"):
                entry["exts"].add(ext)
            else:
                entry["exts"].add("mp4")
            size = f.get("filesize") or f.get("filesize_approx")
            if isinstance(size, int) and size > 0:
                if entry["filesize"] is None or size > entry["filesize"]:
                    entry["filesize"] = size

    # Map standard heights cleanly while keeping non-standard if needed
    qualities: List[QualityOption] = []
    for h in sorted(by_height.keys()):
        info = by_height[h]
        qualities.append(
            QualityOption(
                quality=f"{h}p",
                height=h,
                exts=sorted(info["exts"]) or ["mp4"],
                filesize=info["filesize"],
            )
        )

    if not all_exts:
        all_exts.add("mp4")

    return qualities, sorted(all_exts), audio_available


async def analyze_video_url(raw_url: str) -> AnalyzeResponse:
    url = validate_url(raw_url)
    adapter = detect_platform(url)
    adapter.ensure_supported()

    cached = _ANALYZE_CACHE.get(url)
    if cached and (time.monotonic() - cached[0]) < _ANALYZE_CACHE_TTL:
        return cached[1]

    def _extract_in_process() -> Dict[str, Any]:
        import yt_dlp

        ydl_opts: Dict[str, Any] = {
            "quiet": True,
            "no_warnings": True,
            "noplaylist": True,
            "skip_download": True,
            "socket_timeout": 15,
            "extract_flat": False,
            "extractor_args": {
                "youtube": {
                    "player_client": ["android_vr", "tv", "web"],
                }
            },
        }
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(url, download=False)
            if info and "entries" in info and info["entries"]:
                info = next((e for e in info["entries"] if e), info)
            return info or {}

    try:
        info = await asyncio.wait_for(asyncio.to_thread(_extract_in_process), timeout=40)
    except asyncio.TimeoutError:
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail="Timed out while analyzing the video URL. Please try again.",
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=_friendly_ytdlp_error(str(exc), adapter.name),
        )

    if not info:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="No video metadata returned for this URL.",
        )

    duration = info.get("duration")
    if isinstance(duration, (int, float)) and duration > settings.MAX_VIDEO_DURATION_SECONDS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Video duration ({int(duration // 60)}m) exceeds the maximum allowed "
                f"limit of {settings.MAX_VIDEO_DURATION_SECONDS // 60} minutes."
            ),
        )

    formats = info.get("formats") or []
    qualities, available_formats, audio_available = _extract_qualities(formats)
    preview_url = _pick_preview_url(formats) or info.get("url")

    thumbs_raw = info.get("thumbnails") or []
    thumbs = [
        t["url"]
        for t in reversed(thumbs_raw)
        if isinstance(t, dict) and isinstance(t.get("url"), str) and t["url"].startswith("http")
    ]
    main_thumb = info.get("thumbnail") or (thumbs[0] if thumbs else None)
    if main_thumb and main_thumb not in thumbs:
        thumbs.insert(0, main_thumb)

    warnings: List[str] = []
    if adapter.status == "limited" and adapter.notes:
        warnings.append(adapter.notes)
    if not preview_url:
        warnings.append("Direct browser preview stream is unavailable for this source, but trimming and downloading still work.")

    estimated_size = info.get("filesize") or info.get("filesize_approx")
    if not estimated_size and qualities:
        estimated_size = qualities[-1].filesize

    response = AnalyzeResponse(
        url=url,
        platform=adapter.id,
        platform_name=adapter.name,
        platform_status=adapter.status,
        title=info.get("title") or "Untitled Video",
        uploader=info.get("uploader") or info.get("channel") or info.get("creator"),
        duration=float(duration) if isinstance(duration, (int, float)) else None,
        thumbnail=main_thumb,
        thumbnails=thumbs[:6],
        qualities=qualities,
        available_formats=available_formats,
        preview_url=preview_url,
        audio_available=audio_available,
        estimated_filesize=estimated_size,
        warnings=warnings,
    )
    if len(_ANALYZE_CACHE) > 100:
        _ANALYZE_CACHE.clear()
        _PROGRESSIVE_CACHE.clear()

    prog_map: Dict[int, str] = {}
    for f in formats:
        if (
            f.get("url")
            and (f.get("ext") or "").lower() == "mp4"
            and f.get("vcodec") not in (None, "none")
            and f.get("acodec") not in (None, "none")
            and str(f.get("protocol", "")).startswith("http")
            and isinstance(f.get("height"), int)
        ):
            prog_map[int(f["height"])] = f["url"]

    now_ts = time.monotonic()
    _ANALYZE_CACHE[url] = (now_ts, response)
    _PROGRESSIVE_CACHE[url] = (now_ts, prog_map)
    return response

