from __future__ import annotations

import ipaddress
import re
import socket
import time
from collections import defaultdict, deque
from typing import Deque, Dict
from urllib.parse import urlparse

from fastapi import HTTPException, Request, status

from app.config import settings

BLOCKED_HOSTNAMES = {
    "localhost",
    "localhost.localdomain",
    "127.0.0.1",
    "0.0.0.0",
    "::1",
    "metadata.google.internal",
    "169.254.169.254",
}

FILENAME_SAFE_RE = re.compile(r"[^A-Za-z0-9._ -]+")


def _is_ip_restricted(ip_str: str) -> bool:
    try:
        ip = ipaddress.ip_address(ip_str)
    except ValueError:
        return True
    return (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    )


def validate_url(raw_url: str) -> str:
    """Validate URL syntax and guard against SSRF / local file / internal network access."""
    url = (raw_url or "").strip()
    if not url:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please enter a video URL.",
        )
    if len(url) > 2048:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="URL exceeds maximum allowed length (2048 characters).",
        )

    parsed = urlparse(url)
    if parsed.scheme.lower() not in {"http", "https"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only http and https URLs are supported.",
        )

    hostname = (parsed.hostname or "").strip().lower()
    if not hostname:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="URL is missing a valid hostname.",
        )

    if (
        hostname in BLOCKED_HOSTNAMES
        or hostname.endswith(".local")
        or hostname.endswith(".internal")
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Internal or local network URLs are not permitted.",
        )

    # Check if hostname is an IP literal
    try:
        ipaddress.ip_address(hostname)
        if _is_ip_restricted(hostname):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Private or reserved IP addresses are not permitted.",
            )
    except ValueError:
        # Resolve DNS to prevent SSRF via public domains pointing to internal IPs
        try:
            addr_info = socket.getaddrinfo(hostname, None)
            for info in addr_info:
                resolved_ip = info[4][0]
                if _is_ip_restricted(resolved_ip):
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="Target domain resolves to a restricted IP address.",
                    )
        except socket.gaierror:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Could not resolve the domain name. Please check the URL.",
            )

    return url


def sanitize_filename(name: str, max_len: int = 80) -> str:
    """Create a filesystem-safe filename stem without path traversal characters."""
    cleaned = FILENAME_SAFE_RE.sub("_", (name or "").strip())
    cleaned = re.sub(r"[_\s]+", " ", cleaned).strip(" ._-")
    if not cleaned:
        return "clipora_media"
    return cleaned[:max_len].strip(" ._-") or "clipora_media"


class RateLimiter:
    """Simple in-memory sliding-window rate limiter keyed by client IP."""

    def __init__(self, max_requests: int, window_seconds: int) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._buckets: Dict[str, Deque[float]] = defaultdict(deque)

    def check(self, request: Request) -> None:
        client_ip = request.client.host if request.client else "unknown"
        now = time.monotonic()
        bucket = self._buckets[client_ip]
        cutoff = now - self.window_seconds
        while bucket and bucket[0] < cutoff:
            bucket.popleft()
        if len(bucket) >= self.max_requests:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many requests. Please wait a moment and try again.",
            )
        bucket.append(now)


rate_limiter = RateLimiter(
    max_requests=settings.RATE_LIMIT_REQUESTS,
    window_seconds=settings.RATE_LIMIT_WINDOW_SECONDS,
)

