from __future__ import annotations

from datetime import datetime
from pathlib import Path
from uuid import uuid4

from ..config import settings


def ensure_upload_dirs() -> None:
    (settings.upload_dir / "students").mkdir(parents=True, exist_ok=True)
    (settings.upload_dir / "sessions").mkdir(parents=True, exist_ok=True)


def save_upload(content: bytes, folder: str, suffix: str = ".jpg") -> str:
    ensure_upload_dirs()
    timestamp = datetime.utcnow().strftime("%Y%m%d_%H%M%S")
    file_name = f"{timestamp}_{uuid4().hex[:10]}{suffix}"

    path = settings.upload_dir / folder / file_name
    path.write_bytes(content)
    return str(path)


def to_relative_path(path: str) -> str:
    p = Path(path)
    base = settings.base_dir
    try:
        return str(p.relative_to(base))
    except ValueError:
        return str(p)
