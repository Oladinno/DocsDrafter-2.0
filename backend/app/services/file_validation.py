"""File upload validation: extensions, magic bytes, MIME types, and filename sanitization."""

from __future__ import annotations

import os
import re

from fastapi import HTTPException

from app.config import settings

ALLOWED_EXTENSIONS: dict[str, set[str]] = {
    "pdf": {"application/pdf"},
    "docx": {"application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/octet-stream"},
    "doc": {"application/msword", "application/octet-stream"},
    "xlsx": {"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/octet-stream"},
    "xls": {"application/vnd.ms-excel", "application/octet-stream"},
    "pptx": {"application/vnd.openxmlformats-officedocument.presentationml.presentation", "application/octet-stream"},
    "ppt": {"application/vnd.ms-powerpoint", "application/octet-stream"},
    "png": {"image/png"},
    "jpg": {"image/jpeg"},
    "jpeg": {"image/jpeg"},
    "webp": {"image/webp"},
    "txt": {"text/plain"},
}

CANONICAL_MIME: dict[str, str] = {
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "doc": "application/msword",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "xls": "application/vnd.ms-excel",
    "pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "ppt": "application/vnd.ms-powerpoint",
    "png": "image/png",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "webp": "image/webp",
    "txt": "text/plain",
}

_SAFE_FILENAME = re.compile(r"[^A-Za-z0-9._-]+")


def sanitize_filename(filename: str | None) -> str:
    base = os.path.basename((filename or "").strip())
    cleaned = _SAFE_FILENAME.sub("-", base).strip("-.")
    return cleaned[:200] or "file"


def validate_upload(data: bytes, filename: str | None, content_type: str | None) -> tuple[str, str, str]:
    """Validate file size, extension, and magic bytes. Returns (safe_name, ext, canonical_mime)."""
    if not data:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")
    if len(data) > settings.max_upload_size_bytes:
        max_mb = settings.max_upload_size_bytes // (1024 * 1024)
        raise HTTPException(status_code=413, detail=f"File exceeds maximum size of {max_mb} MB")

    safe_name = sanitize_filename(filename)
    _, dot_ext = os.path.splitext(safe_name)
    ext = dot_ext.lstrip(".").lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=415,
            detail=f"Unsupported file type '.{ext}'. Allowed: {', '.join(sorted(ALLOWED_EXTENSIONS))}",
        )

    # Magic-byte verification
    if ext == "pdf" and not data.startswith(b"%PDF"):
        raise HTTPException(status_code=415, detail="File content does not match PDF signature")
    if ext == "png" and not data.startswith(b"\x89PNG\r\n\x1a\n"):
        raise HTTPException(status_code=415, detail="File content does not match PNG signature")
    if ext in ("jpg", "jpeg") and not data.startswith(b"\xff\xd8\xff"):
        raise HTTPException(status_code=415, detail="File content does not match JPEG signature")
    if ext == "webp" and not (data.startswith(b"RIFF") and data[8:12] == b"WEBP"):
        raise HTTPException(status_code=415, detail="File content does not match WEBP signature")
    if ext in ("docx", "xlsx", "pptx") and not data.startswith(b"PK\x03\x04"):
        raise HTTPException(status_code=415, detail=f"File content does not match {ext.upper()} signature")
    if ext in ("doc", "xls", "ppt") and not data.startswith(b"\xd0\xcf\x11\xe0"):
        raise HTTPException(status_code=415, detail=f"File content does not match {ext.upper()} signature")
    if ext == "txt":
        try:
            data[:4096].decode("utf-8")
        except UnicodeDecodeError as exc:
            raise HTTPException(status_code=415, detail="Text file must be valid UTF-8") from exc

    return safe_name, ext, CANONICAL_MIME[ext]
