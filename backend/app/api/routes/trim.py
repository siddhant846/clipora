from __future__ import annotations

from fastapi import APIRouter, Request

from app.config import settings
from app.models.schemas import JobCreatedResponse, TrimRequest
from app.services.download_manager import download_manager
from app.services.platform_detector import detect_platform
from app.services.video_processor import process_video_trim
from app.utils.security import rate_limiter, validate_url
from app.utils.time_utils import validate_trim_range

router = APIRouter(tags=["trim"])


@router.post("/trim", response_model=JobCreatedResponse)
async def start_video_trim(payload: TrimRequest, request: Request) -> JobCreatedResponse:
    rate_limiter.check(request)
    url = validate_url(payload.url)
    adapter = detect_platform(url)
    adapter.ensure_supported()

    validate_trim_range(
        payload.start_time,
        payload.end_time,
        max_duration=settings.MAX_VIDEO_DURATION_SECONDS,
    )

    job = download_manager.create_job("Queued clip trimming...")
    download_manager.launch(
        job,
        process_video_trim(
            job,
            url,
            payload.start_time,
            payload.end_time,
            payload.quality,
            payload.precise,
            payload.title,
        ),
    )
    return JobCreatedResponse(
        job_id=job.job_id,
        status=job.status,
        message=job.message,
    )

