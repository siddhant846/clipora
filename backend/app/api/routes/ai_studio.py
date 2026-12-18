from __future__ import annotations

import asyncio
import sys
import uuid
from pathlib import Path
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from app.config import settings
from app.models.schemas import JobCreatedResponse
from app.services.ai_studio.clip_finder import analyze_video_for_clips
from app.services.ai_studio.face_tracker import track_faces_timeline
from app.services.ai_studio.shorts_generator import process_viral_short
from app.services.download_manager import JobRecord, download_manager
from app.services.platform_detector import detect_platform
from app.services.video_processor import _build_format_selector, _find_output_file, _run_ytdlp_with_progress
from app.utils.security import rate_limiter, validate_url
from app.utils.time_utils import validate_trim_range

router = APIRouter(prefix="/ai-studio", tags=["ai-studio"])

# In-memory registry mapping session_id -> {"video_path": Path, "title": str}
_AI_SESSIONS: Dict[str, Dict[str, Any]] = {}
_AI_RESULTS: Dict[str, Dict[str, Any]] = {}

ALLOWED_UPLOAD_EXTS = {".mp4", ".webm", ".mkv", ".mov", ".m4v"}


class GenerateShortRequest(BaseModel):
    session_id: str
    start_time: float = Field(..., ge=0)
    end_time: float = Field(..., gt=0)
    layout: Literal["auto_reframe", "split_blur", "pip_speaker"] = "auto_reframe"
    captions_enabled: bool = True
    caption_style: Literal["ae_impact", "ae_smooth", "ae_creator", "bold_pop", "clean_minimal", "neon_glow", "boxed"] = "ae_impact"
    animation_mode: Literal["impact", "smooth"] = "impact"
    emphasize_keywords: bool = True
    font_family: str = "Arial"
    primary_color: str = "#FFFFFF"
    highlight_color: str = "#26D9C3"
    position: Literal["bottom", "center", "top"] = "bottom"
    words: List[Dict[str, Any]] = Field(default_factory=list)
    transcript: str = ""
    clip_title: str = "Clipora Short"
    face_tracking_enabled: bool = True
    manual_focus_x: Optional[float] = None
    face_keyframes: Optional[List[Dict[str, Any]]] = None


class TrackFaceRequest(BaseModel):
    session_id: str
    start_time: float = Field(..., ge=0)
    end_time: float = Field(..., gt=0)


async def _run_ai_analysis_from_url(job: JobRecord, session_id: str, url: str) -> None:
    adapter = detect_platform(url)
    job.status = "downloading"
    job.progress = 5.0
    job.message = f"Downloading video from {adapter.name} for AI analysis..."

    fmt_selector = _build_format_selector("720p", "mp4")
    cmd = [
        sys.executable,
        "-m",
        "yt_dlp",
        "--no-playlist",
        "--newline",
        "--no-warnings",
        "--max-filesize",
        f"{settings.MAX_FILE_SIZE_MB}M",
        "-f",
        fmt_selector,
        "--merge-output-format",
        "mp4",
        "-o",
        str(job.work_dir / "ai_source.%(ext)s"),
        *adapter.yt_dlp_extra_args(),
        url,
    ]
    await _run_ytdlp_with_progress(cmd, job, adapter.name, 5.0, 45.0)

    source_file = _find_output_file(job.work_dir, "ai_source")
    if not source_file or not source_file.exists():
        raise RuntimeError("Failed to download video for AI analysis.")

    _AI_SESSIONS[session_id] = {"video_path": source_file, "title": source_file.stem}

    job.status = "processing"
    job.progress = 55.0
    job.message = "Running Whisper transcription & engagement scoring..."

    result = await analyze_video_for_clips(source_file, job.work_dir, job=job)
    _AI_RESULTS[job.job_id] = {
        "session_id": session_id,
        "source_preview_url": f"/api/ai-studio/source/{session_id}",
        **result,
    }
    job.status = "completed"
    job.progress = 100.0
    job.message = f"Found {len(result['clips'])} suggested clips"


async def _run_ai_analysis_from_file(job: JobRecord, session_id: str, source_file: Path, title: str) -> None:
    _AI_SESSIONS[session_id] = {"video_path": source_file, "title": title}
    job.status = "processing"
    job.progress = 30.0
    job.message = "Running Whisper transcription & engagement scoring..."

    result = await analyze_video_for_clips(source_file, job.work_dir, job=job)
    _AI_RESULTS[job.job_id] = {
        "session_id": session_id,
        "source_preview_url": f"/api/ai-studio/source/{session_id}",
        **result,
    }
    job.status = "completed"
    job.progress = 100.0
    job.message = f"Found {len(result['clips'])} suggested clips"


@router.post("/analyze", response_model=JobCreatedResponse)
async def analyze_for_shorts(
    request: Request,
    url: Optional[str] = Form(None),
    file: Optional[UploadFile] = File(None),
) -> JobCreatedResponse:
    rate_limiter.check(request)
    session_id = uuid.uuid4().hex

    if file is not None and file.filename:
        suffix = Path(file.filename).suffix.lower()
        if suffix not in ALLOWED_UPLOAD_EXTS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unsupported video format '{suffix}'.",
            )
        job = download_manager.create_job("Uploading video for AI Studio...")
        dest = job.work_dir / f"ai_source{suffix}"
        total = 0
        with dest.open("wb") as out_f:
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                total += len(chunk)
                if total > settings.max_file_size_bytes:
                    dest.unlink(missing_ok=True)
                    raise HTTPException(
                        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                        detail=f"File exceeds {settings.MAX_FILE_SIZE_MB} MB limit.",
                    )
                out_f.write(chunk)
        download_manager.launch(
            job, _run_ai_analysis_from_file(job, session_id, dest, Path(file.filename).stem)
        )
        return JobCreatedResponse(job_id=job.job_id, status=job.status, message=job.message)

    if url and url.strip():
        clean_url = validate_url(url)
        adapter = detect_platform(clean_url)
        adapter.ensure_supported()
        job = download_manager.create_job("Queued for AI Clip Finder...")
        download_manager.launch(job, _run_ai_analysis_from_url(job, session_id, clean_url))
        return JobCreatedResponse(job_id=job.job_id, status=job.status, message=job.message)

    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="Please provide a video URL or upload a video file.",
    )


@router.get("/analyze-result/{job_id}")
async def get_ai_analysis_result(job_id: str) -> Dict[str, Any]:
    st = download_manager.get_status(job_id)
    if not st:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Analysis job not found.")
    result = _AI_RESULTS.get(job_id)
    return {
        "job": st.model_dump(),
        "result": result,
    }


@router.get("/source/{session_id}")
async def stream_ai_source(session_id: str) -> FileResponse:
    sess = _AI_SESSIONS.get(session_id)
    if not sess or not sess["video_path"].exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Source video expired or not found.")
    return FileResponse(path=str(sess["video_path"]), media_type="video/mp4")


@router.post("/track-face")
async def track_face_in_clip(payload: TrackFaceRequest, request: Request) -> Dict[str, Any]:
    rate_limiter.check(request)
    sess = _AI_SESSIONS.get(payload.session_id)
    if not sess or not sess["video_path"].exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="AI Studio session expired. Please re-analyze the video.",
        )
    validate_trim_range(payload.start_time, payload.end_time, max_duration=180)
    return await asyncio.to_thread(
        track_faces_timeline, sess["video_path"], payload.start_time, payload.end_time
    )


@router.post("/generate-short", response_model=JobCreatedResponse)
async def generate_short(payload: GenerateShortRequest, request: Request) -> JobCreatedResponse:
    rate_limiter.check(request)
    sess = _AI_SESSIONS.get(payload.session_id)
    if not sess or not sess["video_path"].exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="AI Studio session expired. Please re-analyze the video.",
        )

    validate_trim_range(payload.start_time, payload.end_time, max_duration=180)

    job = download_manager.create_job("Queued Viral Short generation...")
    download_manager.launch(
        job,
        process_viral_short(
            job=job,
            source_video=sess["video_path"],
            start_time=payload.start_time,
            end_time=payload.end_time,
            layout=payload.layout,
            captions_enabled=payload.captions_enabled,
            caption_style=payload.caption_style,
            animation_mode=payload.animation_mode,
            emphasize_keywords=payload.emphasize_keywords,
            font_family=payload.font_family,
            primary_color=payload.primary_color,
            highlight_color=payload.highlight_color,
            position=payload.position,
            words=payload.words,
            transcript=payload.transcript,
            clip_title=payload.clip_title,
            face_tracking_enabled=payload.face_tracking_enabled,
            manual_focus_x=payload.manual_focus_x,
            face_keyframes=payload.face_keyframes,
        ),
    )
    return JobCreatedResponse(job_id=job.job_id, status=job.status, message=job.message)

