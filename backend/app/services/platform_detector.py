from __future__ import annotations

from typing import List, Type
from urllib.parse import urlparse

from app.adapters.base import BasePlatformAdapter
from app.adapters.platforms_supported import (
    DailymotionAdapter,
    RedditAdapter,
    TwitterAdapter,
    VimeoAdapter,
    YouTubeAdapter,
)
from app.adapters.platforms_limited import (
    FacebookAdapter,
    GenericAdapter,
    InstagramAdapter,
    LinkedInAdapter,
    PinterestAdapter,
    SnapchatAdapter,
    TikTokAdapter,
)
from app.models.schemas import PlatformInfo

ALL_ADAPTERS: List[Type[BasePlatformAdapter]] = [
    YouTubeAdapter,
    InstagramAdapter,
    FacebookAdapter,
    TikTokAdapter,
    TwitterAdapter,
    RedditAdapter,
    PinterestAdapter,
    VimeoAdapter,
    DailymotionAdapter,
    LinkedInAdapter,
    SnapchatAdapter,
]


def detect_platform(url: str) -> Type[BasePlatformAdapter]:
    """Identify the matching platform adapter from a validated URL."""
    hostname = (urlparse(url).hostname or "").lower()
    for adapter in ALL_ADAPTERS:
        if adapter.matches(hostname):
            return adapter
    return GenericAdapter


def list_platforms() -> List[PlatformInfo]:
    """Return the capability matrix for all 11 target platforms."""
    return [adapter.to_info() for adapter in ALL_ADAPTERS]

