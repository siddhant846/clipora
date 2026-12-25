from __future__ import annotations

from typing import List, Literal, Optional
from pydantic import BaseModel, Field


PlatformStatus = Literal["supported", "limited", "coming_soon"]


class PlatformInfo(BaseModel):
    id: str
    name: str
    status: PlatformStatus
    description: str
    supports_trim: bool = True
    supports_audio: bool = True
    notes: Optional[str] = None


class VideoFormat(BaseModel):
    format_id: str
    ext: str
    resolution: str
    height: Optional[int] = None
    width: Optional[int] = None
    fps: Optional[float] = None
    vcodec: Optional[str] = None
    acodec: Optional[str] = None
    filesize: Optional[int] = None
    has_audio: bool = True
    has_video: bool = True
    label: str


class QualityOption(BaseModel):
    quality: str
    height: int
    exts: List[str]
    filesize: Optional[int] = None


class AnalyzeRequest(BaseModel):
    url: str = Field(..., min_length=5, max_length=2048)


class AnalyzeResponse(BaseModel):
    url: str
    platform: str
    platform_name: str
    platform_status: PlatformStatus
    title: str
    uploader: Optional[str] = None
    duration: Optional[float] = None
    thumbnail: Optional[str] = None
    thumbnails: List[str] = Field(default_factory=list)
    qualities: List[QualityOption] = Field(default_factory=list)
    available_formats: List[str] = Field(default_factory=list)
    preview_url: Optional[str] = None
    audio_available: bool = True
    estimated_filesize: Optional[int] = None
    warnings: List[str] = Field(default_factory=list)


class DownloadRequest(BaseModel):
    url: str = Field(..., min_length=5, max_length=2048)
    quality: str = Field(default="best")
    format: Literal["mp4", "webm"] = "mp4"
    title: Optional[str] = None


class TrimRequest(BaseModel):
    url: str = Field(..., min_length=5, max_length=2048)
    start_time: float = Field(..., ge=0)
    end_time: float = Field(..., gt=0)
    quality: str = Field(default="best")
    precise: bool = Field(
        default=True,
        description="Re-encode for frame-accurate trimming when true; keyframe stream-copy when false.",
    )
    title: Optional[str] = None


class AudioRequest(BaseModel):
    url: str = Field(..., min_length=5, max_length=2048)
    format: Literal["mp3", "wav"] = "mp3"
    bitrate: Literal["128", "192", "320"] = "192"
    title: Optional[str] = None


class SubtitleRequest(BaseModel):
    url: str = Field(..., min_length=5, max_length=2048)
    words_per_cue: Literal[1, 2, 3] = 2
    title: Optional[str] = None


class ThumbnailRequest(BaseModel):
    url: str = Field(..., min_length=5, max_length=2048)
    thumbnail_url: Optional[str] = None


JobState = Literal["pending", "downloading", "processing", "completed", "failed"]


class JobCreatedResponse(BaseModel):
    job_id: str
    status: JobState
    message: str
    direct_url: Optional[str] = None
    filename: Optional[str] = None


class JobStatusResponse(BaseModel):
    job_id: str
    status: JobState
    progress: float = 0.0
    message: str = ""
    filename: Optional[str] = None
    filesize: Optional[int] = None
    error: Optional[str] = None
    download_url: Optional[str] = None
    saved_path: Optional[str] = None

