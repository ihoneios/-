from __future__ import annotations

import io
import re

from PIL import Image

from app.core.config import settings
from tests.helpers import create_admin, create_buyer, admin_headers, buyer_headers

PREFIX = "/api/v1"


def _image_bytes(fmt: str) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (12, 8), color=(120, 90, 220)).save(buf, format=fmt)
    return buf.getvalue()


def _upload(client, content: bytes, filename: str = "a.png", content_type: str = "image/png", headers=None):
    return client.post(
        f"{PREFIX}/admin/uploads/images",
        files={"file": (filename, io.BytesIO(content), content_type)},
        headers=headers or {},
    )


def test_upload_valid_formats_and_static_access(client, db):
    create_admin(db)
    headers = admin_headers(client)
    assert "acg_mall_test_" in str(settings.upload_path).replace("\\", "/")

    for fmt, ext in (("PNG", "png"), ("JPEG", "jpg"), ("WEBP", "webp")):
        resp = _upload(client, _image_bytes(fmt), filename=f"evil.{ext}", headers=headers)
        assert resp.status_code == 201, resp.text
        data = resp.json()
        assert re.fullmatch(r"/uploads/\d{6}/[0-9a-f]{32}\." + ext, data["url"])
        assert data["width"] == 12 and data["height"] == 8 and data["size"] > 0
        assert client.get(data["url"]).status_code == 200
        assert (settings.upload_path / data["url"].removeprefix("/uploads/")).exists()


def test_upload_rejects_invalid_type_size_and_auth(client, db):
    create_admin(db)
    create_buyer(db)
    headers = admin_headers(client)
    buyer = buyer_headers(client)

    assert _upload(client, _image_bytes("PNG"), headers={}).status_code == 401
    assert _upload(client, _image_bytes("PNG"), headers=buyer).status_code == 401
    assert client.post(f"{PREFIX}/admin/uploads/images", headers=headers).json()["code"] == "VALIDATION_ERROR"

    empty = _upload(client, b"", headers=headers)
    assert empty.status_code == 400 and empty.json()["code"] == "UPLOAD_INVALID_TYPE"

    too_big = _upload(client, b"x" * (settings.max_upload_size + 1), headers=headers)
    assert too_big.status_code == 413 and too_big.json()["code"] == "UPLOAD_TOO_LARGE"

    for payload, name, ctype in (
        (b"<script>alert(1)</script>", "x.png", "image/png"),
        (_image_bytes("GIF"), "x.gif", "image/gif"),
        (b"<svg xmlns='http://www.w3.org/2000/svg'></svg>", "x.svg", "image/svg+xml"),
    ):
        resp = _upload(client, payload, filename=name, content_type=ctype, headers=headers)
        assert resp.status_code == 400 and resp.json()["code"] == "UPLOAD_INVALID_TYPE"
