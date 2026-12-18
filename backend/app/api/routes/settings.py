from __future__ import annotations

from typing import List, Optional
from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.services.settings_service import get_download_settings, update_download_settings

router = APIRouter(tags=["settings"])


class SettingsPayload(BaseModel):
    download_path: Optional[str] = None
    download_paths: Optional[List[str]] = None
    active_download_path: Optional[str] = None


class SettingsResponse(BaseModel):
    download_path: Optional[str] = None
    download_paths: List[str] = Field(default_factory=list)
    active_download_path: Optional[str] = None
    message: str = ""


@router.get("/settings", response_model=SettingsResponse)
async def read_settings() -> SettingsResponse:
    active, paths = get_download_settings()
    return SettingsResponse(
        download_path=active,
        download_paths=paths,
        active_download_path=active,
        message="OK",
    )


@router.post("/settings", response_model=SettingsResponse)
async def update_settings(payload: SettingsPayload) -> SettingsResponse:
    active, paths = update_download_settings(
        download_path=payload.download_path,
        download_paths=payload.download_paths,
        active_download_path=payload.active_download_path,
    )
    msg = (
        f"Downloads will also be saved to: {active}"
        if active
        else "Using browser default download folder."
    )
    return SettingsResponse(
        download_path=active,
        download_paths=paths,
        active_download_path=active,
        message=msg,
    )
