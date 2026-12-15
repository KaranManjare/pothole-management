from pathlib import Path
from uuid import uuid4

from fastapi import HTTPException, UploadFile

from app.config import settings

ALLOWED_TYPES = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}


def save_upload(upload: UploadFile, category: str) -> str:
    extension = ALLOWED_TYPES.get(upload.content_type or "")
    if not extension:
        raise HTTPException(status_code=415, detail="Upload a JPEG, PNG, or WebP image")
    content = upload.file.read(settings.max_upload_bytes + 1)
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded image is empty")
    if len(content) > settings.max_upload_bytes:
        raise HTTPException(status_code=413, detail=f"Image exceeds the {settings.max_upload_bytes // (1024 * 1024)} MB upload limit")
    valid_signature = {
        "image/jpeg": content.startswith(b"\xff\xd8\xff"),
        "image/png": content.startswith(b"\x89PNG\r\n\x1a\n"),
        "image/webp": len(content) >= 12 and content.startswith(b"RIFF") and content[8:12] == b"WEBP",
    }
    if not valid_signature.get(upload.content_type or "", False):
        raise HTTPException(status_code=415, detail="Image contents do not match the declared file type")
    directory = Path(settings.upload_dir) / category
    directory.mkdir(parents=True, exist_ok=True)
    name = f"{uuid4().hex}{extension}"
    (directory / name).write_bytes(content)
    return f"/uploads/{category}/{name}"
