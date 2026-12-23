from __future__ import annotations

import io

from PIL import Image

from app.core.config import settings
from tests.helpers import create_admin, login_admin, register_user


def _headers(client, db):
    create_admin(db)
    return login_admin(client)


def _image_bytes(fmt: str = "PNG", size: tuple[int, int] = (120, 80), color=(232, 93, 138)) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", size, color).save(buffer, format=fmt)
    return buffer.getvalue()


def test_upload_png_jpeg_webp_success(client, db):
    h = _headers(client, db)
    for fmt, mime, suffix in (("PNG", "image/png", "png"), ("JPEG", "image/jpeg", "jpg"), ("WEBP", "image/webp", "webp")):
        data = _image_bytes(fmt)
        resp = client.post(
            "/api/v1/admin/uploads/images",
            files={"file": (f"cover.{suffix}", data, mime)},
            headers=h,
        )
        assert resp.status_code == 201, resp.text
        body = resp.json()
        assert body["url"].startswith("/uploads/") and body["url"].endswith(f".{suffix}")
        assert body["width"] == 120 and body["height"] == 80
        assert body["size"] == len(data)

        # 落盘且可被静态访问
        disk_path = settings.upload_path / body["url"].removeprefix("/uploads/")
        assert disk_path.exists() and disk_path.read_bytes() == data
        static = client.get(body["url"])
        assert static.status_code == 200
        assert static.content == data


def test_upload_rejects_invalid_files(client, db):
    h = _headers(client, db)

    fake = client.post(
        "/api/v1/admin/uploads/images",
        files={"file": ("evil.png", b"this is not an image", "image/png")},
        headers=h,
    )
    assert fake.status_code == 400
    assert fake.json()["code"] == "UPLOAD_INVALID_TYPE"

    gif = client.post(
        "/api/v1/admin/uploads/images",
        files={"file": ("anim.gif", _image_bytes("GIF"), "image/gif")},
        headers=h,
    )
    assert gif.status_code == 400
    assert gif.json()["code"] == "UPLOAD_INVALID_TYPE"

    empty = client.post(
        "/api/v1/admin/uploads/images",
        files={"file": ("empty.png", b"", "image/png")},
        headers=h,
    )
    assert empty.status_code == 400
    assert empty.json()["code"] == "UPLOAD_INVALID_TYPE"

    # 文件名伪装成 png 但真实内容是 GIF
    disguised = client.post(
        "/api/v1/admin/uploads/images",
        files={"file": ("fake.png", _image_bytes("GIF"), "image/png")},
        headers=h,
    )
    assert disguised.status_code == 400


def test_upload_size_limit(client, db):
    h = _headers(client, db)
    too_large = b"\x89PNG\r\n\x1a\n" + b"0" * (settings.max_upload_size + 10)
    resp = client.post(
        "/api/v1/admin/uploads/images",
        files={"file": ("big.png", too_large, "image/png")},
        headers=h,
    )
    assert resp.status_code == 413
    assert resp.json()["code"] == "UPLOAD_TOO_LARGE"


def test_upload_requires_admin(client, db):
    data = _image_bytes("PNG")
    resp = client.post("/api/v1/admin/uploads/images", files={"file": ("a.png", data, "image/png")})
    assert resp.status_code == 401

    pair = register_user(client, "shopper@example.com")
    uh = {"Authorization": f"Bearer {pair['access_token']}"}
    resp = client.post("/api/v1/admin/uploads/images", files={"file": ("a.png", data, "image/png")}, headers=uh)
    assert resp.status_code == 401
