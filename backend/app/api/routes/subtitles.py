from __future__ import annotations

from fastapi import APIRouter, Request

from app.models.schemas import JobCreatedResponse, SubtitleRequest
from app.services.download_manager import download_manager
from app.services.platform_detector import detect_platform
from app.services.subtitle_service import process_subtitle_extraction
from app.utils.security import rate_limiter, validate_url

router = APIRouter(tags=["subtitles"])


@router.post("/subtitles", response_model=JobCreatedResponse)
async def start_subtitle_download(payload: SubtitleRequest, request: Request) -> JobCreatedResponse:
    rate_limiter.check(request)
    url = validate_url(payload.url)
    adapter = detect_platform(url)
    adapter.ensure_supported()

    job = download_manager.create_job("Queued SRT subtitle generation...")
    download_manager.launch(
        job,
        process_subtitle_extraction(job, url, payload.words_per_cue, payload.title),
    )
    return JobCreatedResponse(
        job_id=job.job_id,
        status=job.status,
        message=job.message,
    )
