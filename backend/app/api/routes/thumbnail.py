from __future__ import annotations

import httpx
from fastapi import APIRouter, HTTPException, Request, status
from fastapi.responses import Response

from app.models.schemas import ThumbnailRequest
from app.services.video_extractor import analyze_video_url
from app.utils.security import rate_limiter, sanitize_filename, validate_url

router = APIRouter(tags=["thumbnail"])


@router.post("/thumbnail")
async def download_thumbnail(payload: ThumbnailRequest, request: Request) -> Response:
    rate_limiter.check(request)
    target_thumb = payload.thumbnail_url
    title = "clipora_thumbnail"

    if target_thumb:
        target_thumb = validate_url(target_thumb)
    else:
        meta = await analyze_video_url(payload.url)
        if not meta.thumbnail:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="No thumbnail available for this video.",
            )
        target_thumb = validate_url(meta.thumbnail)
        title = meta.title

    try:
        async with httpx.AsyncClient(timeout=15.0, follow_redirects=True) as client:
            resp = await client.get(target_thumb)
            resp.raise_for_status()
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Failed to fetch the video thumbnail.",
        )

    content_type = resp.headers.get("content-type", "image/jpeg").split(";")[0].strip()
    if not content_type.startswith("image/"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Target thumbnail URL did not return an image.",
        )

    ext = "png" if "png" in content_type else "webp" if "webp" in content_type else "jpg"
    safe_name = f"{sanitize_filename(title)}.{ext}"

    return Response(
        content=resp.content,
        media_type=content_type,
        headers={"Content-Disposition": f'attachment; filename="{safe_name}"'},
    )

