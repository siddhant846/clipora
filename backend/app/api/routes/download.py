from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request, status
from fastapi.responses import FileResponse

from app.models.schemas import DownloadRequest, JobCreatedResponse, JobStatusResponse
from app.services.download_manager import download_manager
from app.services.platform_detector import detect_platform
from app.services.video_processor import process_video_download
from app.utils.security import rate_limiter, validate_url

router = APIRouter(tags=["download"])


@router.post("/download", response_model=JobCreatedResponse)
async def start_video_download(payload: DownloadRequest, request: Request) -> JobCreatedResponse:
    rate_limiter.check(request)
    url = validate_url(payload.url)
    adapter = detect_platform(url)
    adapter.ensure_supported()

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

