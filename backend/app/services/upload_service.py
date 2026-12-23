from __future__ import annotations

import io
import uuid
from pathlib import Path

from fastapi import UploadFile
from PIL import Image, UnidentifiedImageError

from app.core.errors import AppError
from app.core.timeutil import utcnow

FORMAT_EXTENSIONS = {"JPEG": "jpg", "PNG": "png", "WEBP": "webp"}
MAX_PIXELS = 40_000_000


def save_image(file: UploadFile, upload_root: Path, max_size: int) -> dict:
    """按文件头识别真实格式并落盘；不信任扩展名与 Content-Type。"""
    data = file.file.read(max_size + 1)
    if not data:
        raise AppError(400, "UPLOAD_INVALID_TYPE", "上传文件为空")
    if len(data) > max_size:
        raise AppError(413, "UPLOAD_TOO_LARGE", "图片大小不能超过 5 MB")

    try:
        with Image.open(io.BytesIO(data)) as image:
            image_format = image.format
            width, height = image.size
            if image_format not in FORMAT_EXTENSIONS:
                raise AppError(400, "UPLOAD_INVALID_TYPE", "仅支持 jpg / jpeg / png / webp 图片")
            if width <= 0 or height <= 0 or width * height > MAX_PIXELS:
                raise AppError(400, "UPLOAD_INVALID_TYPE", "图片尺寸过大或无效")
            image.load()
    except AppError:
        raise
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        raise AppError(400, "UPLOAD_INVALID_TYPE", "仅支持 jpg / jpeg / png / webp 图片")

    subdir = utcnow().strftime("%Y%m")
    target_dir = upload_root / subdir
    target_dir.mkdir(parents=True, exist_ok=True)
    filename = f"{uuid.uuid4().hex}.{FORMAT_EXTENSIONS[image_format]}"
    (target_dir / filename).write_bytes(data)

    return {
        "url": f"/uploads/{subdir}/{filename}",
        "width": width,
        "height": height,
        "size": len(data),
    }
