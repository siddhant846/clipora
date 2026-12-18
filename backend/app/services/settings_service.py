from __future__ import annotations

import json
import os
import shutil
from pathlib import Path
from typing import Optional

from fastapi import HTTPException, status

from app.config import settings

SETTINGS_FILE = settings.BASE_DIR / ".clipora_settings.json"

FORBIDDEN_PREFIXES = (
    "c:\\windows",
    "c:\\program files",
    "c:\\program files (x86)",
    "/etc",
    "/usr",
    "/bin",
    "/sbin",
    "/system",
    "/library",
)


def _read_store() -> dict:
    if not SETTINGS_FILE.exists():
        return {}
    try:
        return json.loads(SETTINGS_FILE.read_text(encoding="utf-8"))
    except Exception:
        return {}


def _write_store(data: dict) -> None:
    SETTINGS_FILE.write_text(json.dumps(data, indent=2), encoding="utf-8")


def get_download_path() -> Optional[str]:
    data = _read_store()
    val = data.get("download_path")
    return str(val) if val else None


def validate_and_set_download_path(raw_path: Optional[str]) -> Optional[str]:
    cleaned = (raw_path or "").strip()
    if not cleaned:
        data = _read_store()
        data["download_path"] = None
        _write_store(data)
        return None

    try:
        target = Path(cleaned).expanduser().resolve()
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid folder path syntax.",
        )

    lower_str = str(target).lower().rstrip("\\/")
    if len(lower_str) <= 3 and lower_str.endswith(":"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot use a drive root directly. Please choose a subfolder.",
        )
    if any(lower_str == p or lower_str.startswith(p + "\\") or lower_str.startswith(p + "/") for p in FORBIDDEN_PREFIXES):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="System directories cannot be used as a download folder.",
        )

    try:
        target.mkdir(parents=True, exist_ok=True)
        probe = target / ".clipora_write_test"
        probe.write_text("ok", encoding="utf-8")
        probe.unlink(missing_ok=True)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Folder is not writable or could not be created: {exc}",
        )

    data = _read_store()
    data["download_path"] = str(target)
    _write_store(data)
    return str(target)


def copy_to_configured_folder(source_path: Path, filename: str) -> Optional[str]:
    """If the user configured a custom download folder, copy the finished file there."""
    dest_dir_str = get_download_path()
    if not dest_dir_str or not source_path.exists():
        return None

    dest_dir = Path(dest_dir_str)
    if not dest_dir.exists():
        try:
            dest_dir.mkdir(parents=True, exist_ok=True)
        except Exception:
            return None

    safe_name = os.path.basename(filename) or source_path.name
    candidate = dest_dir / safe_name
    stem = candidate.stem
    suffix = candidate.suffix
    counter = 1
    while candidate.exists():
        candidate = dest_dir / f"{stem}_{counter}{suffix}"
        counter += 1

    try:
        shutil.copy2(source_path, candidate)
        return str(candidate)
    except Exception:
        return None

