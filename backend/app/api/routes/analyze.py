from __future__ import annotations

from typing import List
from fastapi import APIRouter, Request

from app.models.schemas import AnalyzeRequest, AnalyzeResponse, PlatformInfo
from app.services.platform_detector import list_platforms
from app.services.video_extractor import analyze_video_url
from app.utils.security import rate_limiter

router = APIRouter(tags=["analyze"])


@router.post("/analyze", response_model=AnalyzeResponse)
async def analyze_url(payload: AnalyzeRequest, request: Request) -> AnalyzeResponse:
    rate_limiter.check(request)
    return await analyze_video_url(payload.url)


@router.get("/platforms", response_model=List[PlatformInfo])
async def get_platforms() -> List[PlatformInfo]:
    return list_platforms()

