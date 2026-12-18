from __future__ import annotations

from fastapi import APIRouter, Request

from app.models.schemas import AudioRequest, JobCreatedResponse
from app.services.audio_processor import process_audio_extraction
from app.services.download_manager import download_manager
from app.services.platform_detector import detect_platform
from app.utils.security import rate_limiter, validate_url

router = APIRouter(tags=["audio"])


@router.post("/audio", response_model=JobCreatedResponse)
async def start_audio_extraction(payload: AudioRequest, request: Request) -> JobCreatedResponse:
    rate_limiter.check(request)
    url = validate_url(payload.url)
    adapter = detect_platform(url)
    adapter.ensure_supported()

    job = download_manager.create_job("Queued audio extraction...")
    download_manager.launch(
        job,
        process_audio_extraction(job, url, payload.format, payload.bitrate, payload.title),
    )
    return JobCreatedResponse(
        job_id=job.job_id,
        status=job.status,
        message=job.message,
    )

