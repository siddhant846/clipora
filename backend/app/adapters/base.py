from __future__ import annotations

from typing import List, Optional, Tuple
from fastapi import HTTPException, status

from app.models.schemas import PlatformInfo, PlatformStatus


class BasePlatformAdapter:
    """Base adapter defining platform detection, capability metadata, and extraction rules."""

    id: str = "generic"
    name: str = "Generic Web"
    status: PlatformStatus = "limited"
    description: str = "Publicly accessible direct video links and compatible pages."
    supports_trim: bool = True
    supports_audio: bool = True
    notes: Optional[str] = None
    domains: Tuple[str, ...] = ()

    @classmethod
    def matches(cls, hostname: str) -> bool:
        host = hostname.lower().lstrip("www.")
        return any(host == d or host.endswith(f".{d}") for d in cls.domains)

    @classmethod
    def to_info(cls) -> PlatformInfo:
        return PlatformInfo(
            id=cls.id,
            name=cls.name,
            status=cls.status,
            description=cls.description,
            supports_trim=cls.supports_trim,
            supports_audio=cls.supports_audio,
            notes=cls.notes,
        )

    @classmethod
    def ensure_supported(cls) -> None:
        if cls.status == "coming_soon":
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=(
                    f"{cls.name} is not currently supported for automated extraction. "
                    f"{cls.notes or 'This platform requires authentication or restricts public access.'}"
                ),
            )

    @classmethod
    def yt_dlp_extra_args(cls) -> List[str]:
        return []

