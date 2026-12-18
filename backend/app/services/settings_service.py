from __future__ import annotations

import json
import os
import shutil
from pathlib import Path
from typing import List, Optional, Tuple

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


def _validate_single_path(raw_path: str) -> str:
    cleaned = (raw_path or "").strip()
    if not cleaned:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Folder path cannot be empty.",
        )

    if os.name != "nt" and (len(cleaned) >= 2 and cleaned[1] == ":" and cleaned[0].isalpha()):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cloud backend cannot access Windows paths directly. Click 'Browse Folder (This PC)' in Settings to save directly to your computer.",
        )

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
    if any(
        lower_str == p or lower_str.startswith(p + "\\") or lower_str.startswith(p + "/")
        for p in FORBIDDEN_PREFIXES
    ):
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

    return str(target)


def get_download_settings() -> Tuple[Optional[str], List[str]]:
    data = _read_store()
    raw_paths = data.get("download_paths")
    paths: List[str] = [str(p) for p in raw_paths if p] if isinstance(raw_paths, list) else []
    active = data.get("active_download_path") or data.get("download_path")
    active_str = str(active) if active else None
    if active_str and active_str not in paths:
        paths.insert(0, active_str)
    return active_str, paths


def get_download_path() -> Optional[str]:
    active, _ = get_download_settings()
    return active


def update_download_settings(
    download_path: Optional[str] = None,
    download_paths: Optional[List[str]] = None,
    active_download_path: Optional[str] = None,
) -> Tuple[Optional[str], List[str]]:
    data = _read_store()

    if download_paths is not None:
        validated_paths: List[str] = []
        seen = set()
        for p in download_paths:
            if not p or not p.strip():
                continue
            resolved = _validate_single_path(p)
            key = resolved.lower()
            if key not in seen:
                seen.add(key)
                validated_paths.append(resolved)

        active_resolved: Optional[str] = None
        if active_download_path and active_download_path.strip():
            active_resolved = _validate_single_path(active_download_path)
            if active_resolved.lower() not in seen:
                validated_paths.append(active_resolved)

        data["download_paths"] = validated_paths
        data["active_download_path"] = active_resolved
        data["download_path"] = active_resolved
        _write_store(data)
        return active_resolved, validated_paths

    # Single-path backwards-compatible update
    _, existing_paths = get_download_settings()
    if not download_path or not download_path.strip():
        data["download_paths"] = existing_paths
        data["active_download_path"] = None
        data["download_path"] = None
        _write_store(data)
        return None, existing_paths

    resolved = _validate_single_path(download_path)
    if all(p.lower() != resolved.lower() for p in existing_paths):
        existing_paths.append(resolved)

    data["download_paths"] = existing_paths
    data["active_download_path"] = resolved
    data["download_path"] = resolved
    _write_store(data)
    return resolved, existing_paths


def copy_to_configured_folder(source_path: Path, filename: str) -> Optional[str]:
    """If the user configured an active download folder, copy the finished file there."""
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
