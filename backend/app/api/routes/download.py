from __future__ import annotations

from urllib.parse import quote
import httpx
from fastapi import APIRouter, HTTPException, Query, Request, status
from fastapi.responses import FileResponse, StreamingResponse

from app.models.schemas import DownloadRequest, JobCreatedResponse, JobStatusResponse
from app.services.download_manager import download_manager
from app.services.platform_detector import detect_platform
from app.services.video_extractor import get_cached_title, get_progressive_stream_url
from app.services.video_processor import process_video_download
from app.utils.security import rate_limiter, sanitize_filename, validate_url

router = APIRouter(tags=["download"])


@router.post("/download", response_model=JobCreatedResponse)
async def start_video_download(payload: DownloadRequest, request: Request) -> JobCreatedResponse:
    rate_limiter.check(request)
    url = validate_url(payload.url)
    adapter = detect_platform(url)
    adapter.ensure_supported()

    # Fast-path: if a progressive MP4 already matches this quality, stream directly without disk wait
    if payload.format == "mp4" and get_progressive_stream_url(url, payload.quality):
        resolved_title = (payload.title or "").strip() or get_cached_title(url) or f"clipora_{payload.quality}"
        safe_name = f"{sanitize_filename(resolved_title)}.mp4"
        direct_url = (
            f"/api/stream-direct?url={quote(url, safe='')}"
            f"&quality={quote(payload.quality, safe='')}"
            f"&title={quote(resolved_title, safe='')}"
        )
        return JobCreatedResponse(
            job_id="direct",
            status="completed",
            message="Streaming directly...",
            direct_url=direct_url,
            filename=safe_name,
        )

    job = download_manager.create_job("Queued video download...")
    download_manager.launch(
        job,
        process_video_download(job, url, payload.quality, payload.format, payload.title),
    )
    return JobCreatedResponse(
        job_id=job.job_id,
        status=job.status,
        message=job.message,
    )


@router.get("/stream-direct")
async def stream_direct_video(
    url: str = Query(...),
    quality: str = Query("best"),
    title: str = Query("clipora_video"),
) -> StreamingResponse:
    clean_url = validate_url(url)
    cdn_url = get_progressive_stream_url(clean_url, quality)
    if not cdn_url:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Direct stream expired. Please re-analyze the video.",
        )

    safe_name = f"{sanitize_filename(title)}.mp4"
    client = httpx.AsyncClient(timeout=60.0, follow_redirects=True)
    req = client.build_request("GET", cdn_url)
    resp = await client.send(req, stream=True)
    if resp.status_code >= 400:
        await resp.aclose()
        await client.aclose()
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail="Upstream CDN rejected stream.")

    async def _iter_chunks():
        try:
            async for chunk in resp.aiter_bytes(chunk_size=65536):
                yield chunk
        finally:
            await resp.aclose()
            await client.aclose()

    headers = {"Content-Disposition": f'attachment; filename="{safe_name}"'}
    content_length = resp.headers.get("content-length")
    if content_length:
        headers["Content-Length"] = content_length

    return StreamingResponse(
        _iter_chunks(),
        media_type="video/mp4",
        headers=headers,
    )


@router.get("/status/{job_id}", response_model=JobStatusResponse)
async def get_job_status(job_id: str) -> JobStatusResponse:
    status_res = download_manager.get_status(job_id)
    if not status_res:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Job not found or expired.",
        )
    return status_res


@router.get("/download/{job_id}")
async def fetch_job_file(job_id: str) -> FileResponse:
    job = download_manager.get_job(job_id)
    if not job or job.status != "completed" or not job.output_path or not job.output_path.exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Processed file is not ready or has expired.",
        )
    return FileResponse(
        path=str(job.output_path),
        filename=job.filename or job.output_path.name,
        media_type="application/octet-stream",
    )

