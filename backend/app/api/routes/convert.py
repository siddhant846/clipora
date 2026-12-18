from __future__ import annotations

from pathlib import Path
from typing import Literal

from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile, status

from app.config import settings
from app.models.schemas import JobCreatedResponse
from app.services.download_manager import download_manager
from app.services.video_processor import process_video_conversion
from app.utils.security import rate_limiter

router = APIRouter(tags=["convert"])

ALLOWED_INPUT_EXTS = {".mp4", ".webm", ".mkv", ".mov", ".avi", ".m4v", ".flv"}


@router.post("/convert", response_model=JobCreatedResponse)
async def convert_video_file(
    request: Request,
    file: UploadFile = File(...),
    target_format: Literal["mp4", "webm", "mp3", "wav"] = Form("mp4"),
) -> JobCreatedResponse:
    rate_limiter.check(request)
    filename = file.filename or "upload.mp4"
    suffix = Path(filename).suffix.lower()
    if suffix not in ALLOWED_INPUT_EXTS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported input format '{suffix}'. Supported: {', '.join(sorted(ALLOWED_INPUT_EXTS))}",
        )

    job = download_manager.create_job("Uploading file for conversion...")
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

    stem = Path(filename).stem or "converted"
    download_manager.launch(
        job,
        process_video_conversion(job, input_path, target_format, stem),
    )
    return JobCreatedResponse(
        job_id=job.job_id,
        status=job.status,
        message=job.message,
    )

