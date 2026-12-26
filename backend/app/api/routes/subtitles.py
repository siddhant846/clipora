from __future__ import annotations

from pathlib import Path
from typing import Optional

from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile, status

from app.config import settings
from app.models.schemas import JobCreatedResponse, SubtitleRequest
from app.services.download_manager import download_manager
from app.services.platform_detector import detect_platform
from app.services.subtitle_service import (
    process_local_subtitle_transcription,
    process_subtitle_extraction,
)
from app.utils.security import rate_limiter, validate_url

router = APIRouter(tags=["subtitles"])

ALLOWED_MEDIA_EXTS = {
    ".mp4", ".webm", ".mkv", ".mov", ".avi", ".m4v", ".flv",
    ".mp3", ".wav", ".m4a", ".aac", ".ogg",
}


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


@router.post("/transcribe", response_model=JobCreatedResponse)
async def transcribe_to_srt(
    request: Request,
    words_per_cue: int = Form(2),
    model_size: str = Form("base"),
    language: Optional[str] = Form(None),
    remove_sdh: bool = Form(True),
    url: Optional[str] = Form(None),
    file: Optional[UploadFile] = File(None),
) -> JobCreatedResponse:
    rate_limiter.check(request)

    if words_per_cue not in (1, 2, 3):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="words_per_cue must be 1, 2, or 3.",
        )
    if model_size not in ("tiny", "base", "small", "medium"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="model_size must be tiny, base, small, or medium.",
        )

    if file is not None and file.filename:
        filename = file.filename
        suffix = Path(filename).suffix.lower()
        if suffix not in ALLOWED_MEDIA_EXTS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"Unsupported media format '{suffix}'. "
                    f"Supported: {', '.join(sorted(ALLOWED_MEDIA_EXTS))}"
                ),
            )

        job = download_manager.create_job("Uploading media for SRT transcription...")
        input_path = job.work_dir / f"upload{suffix}"
        total_bytes = 0
        try:
            with input_path.open("wb") as out_f:
                while True:
                    chunk = await file.read(1024 * 1024)
                    if not chunk:
                        break
                    total_bytes += len(chunk)
                    if total_bytes > settings.max_file_size_bytes:
                        raise HTTPException(
                            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                            detail=f"File exceeds maximum size of {settings.MAX_FILE_SIZE_MB} MB.",
                        )
                    out_f.write(chunk)
        except HTTPException:
            input_path.unlink(missing_ok=True)
            raise

        stem = Path(filename).stem or "clipora_subtitles"
        download_manager.launch(
            job,
            process_local_subtitle_transcription(
                job,
                input_path,
                words_per_cue,
                stem,
                model_size=model_size,
                language=language,
                remove_sdh=remove_sdh,
            ),
        )
        return JobCreatedResponse(
            job_id=job.job_id,
            status=job.status,
            message=job.message,
        )

    if url and url.strip():
        clean_url = validate_url(url)
        adapter = detect_platform(clean_url)
        adapter.ensure_supported()

        job = download_manager.create_job("Queued SRT transcription from link...")
        download_manager.launch(
            job,
            process_subtitle_extraction(
                job,
                clean_url,
                words_per_cue,
                None,
                model_size=model_size,
                language=language,
                remove_sdh=remove_sdh,
            ),
        )
        return JobCreatedResponse(
            job_id=job.job_id,
            status=job.status,
            message=job.message,
        )

    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="Please upload a video/audio file or paste a video link.",
    )
