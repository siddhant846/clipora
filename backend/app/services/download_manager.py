from __future__ import annotations

import asyncio
import shutil
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Coroutine, Dict, Optional

from app.config import settings
from app.models.schemas import JobState, JobStatusResponse
from app.services.settings_service import copy_to_configured_folder


@dataclass
class JobRecord:
    job_id: str
    work_dir: Path
    status: JobState = "pending"
    progress: float = 0.0
    message: str = "Queued..."
    output_path: Optional[Path] = None
    filename: Optional[str] = None
    filesize: Optional[int] = None
    error: Optional[str] = None
    saved_path: Optional[str] = None
    created_at: float = field(default_factory=time.time)


class DownloadManager:
    """Manages async media processing jobs, concurrency limits, and temp file cleanup."""

    def __init__(self) -> None:
        self._jobs: Dict[str, JobRecord] = {}
        self._semaphore = asyncio.Semaphore(settings.MAX_CONCURRENT_JOBS)

    def create_job(self, initial_message: str = "Queued for processing...") -> JobRecord:
        job_id = uuid.uuid4().hex
        work_dir = settings.TEMP_DIR / job_id
        work_dir.mkdir(parents=True, exist_ok=True)
        record = JobRecord(job_id=job_id, work_dir=work_dir, message=initial_message)
        self._jobs[job_id] = record
        return record

    def get_job(self, job_id: str) -> Optional[JobRecord]:
        return self._jobs.get(job_id)

    def get_status(self, job_id: str) -> Optional[JobStatusResponse]:
        job = self._jobs.get(job_id)
        if not job:
            return None
        download_url = f"/api/download/{job.job_id}" if job.status == "completed" and job.output_path else None
        return JobStatusResponse(
            job_id=job.job_id,
            status=job.status,
            progress=round(job.progress, 1),
            message=job.message,
            filename=job.filename,
            filesize=job.filesize,
            error=job.error,
            download_url=download_url,
            saved_path=job.saved_path,
        )

    def finalize_job(self, job: JobRecord, output_path: Path, filename: str, message: str = "Ready to download") -> None:
        job.status = "completed"
        job.progress = 100.0
        job.output_path = output_path
        job.filesize = output_path.stat().st_size if output_path.exists() else None
        job.filename = filename
        saved = copy_to_configured_folder(output_path, filename)
        job.saved_path = saved
        job.message = f"{message} • Saved to {saved}" if saved else message

    def launch(self, job: JobRecord, coro: Coroutine) -> None:
        async def _runner() -> None:
            async with self._semaphore:
                try:
                    await coro
                except Exception as exc:
                    job.status = "failed"
                    job.error = str(exc) or "Processing failed."
                    job.message = "Failed"

        asyncio.create_task(_runner())

    def cleanup_expired(self) -> int:
        now = time.time()
        expired_ids = [
            jid
            for jid, rec in self._jobs.items()
            if (now - rec.created_at) > settings.TEMP_RETENTION_SECONDS
        ]
        for jid in expired_ids:
            rec = self._jobs.pop(jid, None)
            if rec and rec.work_dir.exists():
                shutil.rmtree(rec.work_dir, ignore_errors=True)
        return len(expired_ids)


download_manager = DownloadManager()

