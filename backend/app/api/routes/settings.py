from __future__ import annotations

from typing import Optional
from fastapi import APIRouter
from pydantic import BaseModel

from app.services.settings_service import get_download_path, validate_and_set_download_path

router = APIRouter(tags=["settings"])


class SettingsPayload(BaseModel):
    download_path: Optional[str] = None


class SettingsResponse(BaseModel):
    download_path: Optional[str] = None
    message: str = ""


@router.get("/settings", response_model=SettingsResponse)
async def read_settings() -> SettingsResponse:
    return SettingsResponse(download_path=get_download_path(), message="OK")


@router.post("/settings", response_model=SettingsResponse)
async def update_settings(payload: SettingsPayload) -> SettingsResponse:
    saved = validate_and_set_download_path(payload.download_path)
    msg = f"Downloads will also be saved to: {saved}" if saved else "Using browser default download folder."
    return SettingsResponse(download_path=saved, message=msg)

