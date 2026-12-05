from collections.abc import Iterator

import httpx
import pytest
from fastapi.testclient import TestClient

from app.auth import current_user
from app.main import app
from app.supabase_client import get_supabase

TEST_USER = "11111111-1111-1111-1111-111111111111"


class ScriptedSupabase:
    def __init__(self, responses: list[httpx.Response]):
        self._responses = iter(responses)
        self.calls: list[tuple[str, str]] = []

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.calls.append((request.method, request.url.path))
        try:
            return next(self._responses)
        except StopIteration as exc:
            message = f"unexpected extra request: {request.method} {request.url}"
            raise AssertionError(message) from exc


@pytest.fixture
def client_for() -> Iterator:
    def _make(responses: list[httpx.Response], user_id: str = TEST_USER):
        scripted = ScriptedSupabase(responses)
        mock_client = httpx.AsyncClient(
            transport=httpx.MockTransport(scripted.handler), base_url="http://testserver/rest/v1"
        )

        async def override_supabase():
            yield mock_client

        app.dependency_overrides[current_user] = lambda: user_id
        app.dependency_overrides[get_supabase] = override_supabase
        return TestClient(app, raise_server_exceptions=False), scripted

    yield _make
    app.dependency_overrides.clear()


def test_amap_photo_redirects_to_stored_public_url(client_for):
    cached = [{"payload": {"photo_url": "https://example.com/amap-photo.jpg", "raw": {}}}]
    client, _ = client_for([httpx.Response(200, json=cached)])

    resp = client.get("/api/photos/amap/B0FFH00001", follow_redirects=False)

    assert resp.status_code == 302
    assert resp.headers["location"] == "https://example.com/amap-photo.jpg"


@pytest.mark.parametrize("provider", ["amap", "google"])
def test_requesting_json_returns_the_public_photo_url(client_for, monkeypatch, provider):
    from app.api import photos as photos_module

    public_url = "https://example.com/public-photo.jpg"

    async def fake_resolve(photo_name, max_width_px):
        return public_url

    monkeypatch.setattr(photos_module, "_resolve_google_photo_url", fake_resolve)
    cached = [{"payload": {"photo_url": public_url, "raw": {"photos": [{"name": "test-photo"}]}}}]
    client, _ = client_for([httpx.Response(200, json=cached)])

    resp = client.get(f"/api/photos/{provider}/test-poi?format=json", follow_redirects=False)

    assert resp.status_code == 200
    assert resp.json() == {"url": public_url}
    assert resp.headers["cache-control"] == "private, no-store"


def test_amap_photo_missing_returns_404(client_for):
    cached = [{"payload": {"photo_url": None, "raw": {}}}]
    client, _ = client_for([httpx.Response(200, json=cached)])

    resp = client.get("/api/photos/amap/B0FFH00001")

    assert resp.status_code == 404


def test_google_photo_resolves_media_redirect(client_for, monkeypatch):
    cached = [
        {
            "payload": {
                "photo_url": None,
                "raw": {"photos": [{"name": "places/ChIJ123/photos/abc"}]},
            }
        }
    ]
    client, _ = client_for([httpx.Response(200, json=cached)])

    async def fake_resolve(photo_name, max_width_px):
        assert photo_name == "places/ChIJ123/photos/abc"
        assert max_width_px == 480
        return "https://lh3.googleusercontent.com/fake-resolved-photo"

    from app.api import photos as photos_module

    monkeypatch.setattr(photos_module, "_resolve_google_photo_url", fake_resolve)

    resp = client.get("/api/photos/google/ChIJ123", follow_redirects=False)

    assert resp.status_code == 302
    assert resp.headers["location"] == "https://lh3.googleusercontent.com/fake-resolved-photo"


def test_google_photo_missing_returns_404(client_for):
    cached = [{"payload": {"photo_url": None, "raw": {"photos": []}}}]
    client, _ = client_for([httpx.Response(200, json=cached)])

    resp = client.get("/api/photos/google/ChIJ123")

    assert resp.status_code == 404


def test_uncached_poi_returns_404(client_for):
    client, _ = client_for([httpx.Response(200, json=[])])

    resp = client.get("/api/photos/amap/UNKNOWN")

    assert resp.status_code == 404


def test_unknown_provider_returns_404(client_for):
    cached = [{"payload": {"photo_url": None, "raw": {}}}]
    client, _ = client_for([httpx.Response(200, json=cached)])

    resp = client.get("/api/photos/ctrip/UNKNOWN")

    assert resp.status_code == 404


@pytest.mark.asyncio
async def test_resolve_google_photo_url_follows_single_hop_no_key_leaked(monkeypatch):
    """核心安全属性：拿到的重定向目标里不能带我们的 key，整个 key 只在请求参数里出现一次。"""
    from app.api import photos as photos_module

    captured = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["url"] = str(request.url)
        return httpx.Response(302, headers={"location": "https://lh3.googleusercontent.com/xyz"})

    real_async_client = httpx.AsyncClient  # 拿到打补丁之前的原始类，补丁里的 lambda 不能递归调自己
    monkeypatch.setattr(
        photos_module.httpx,
        "AsyncClient",
        lambda **kwargs: real_async_client(transport=httpx.MockTransport(handler), **kwargs),
    )

    class _FakeSettings:
        google_places_key = "secret-key"

    monkeypatch.setattr(photos_module, "get_settings", lambda: _FakeSettings())

    target = await photos_module._resolve_google_photo_url("places/ChIJ123/photos/abc", 480)

    assert target == "https://lh3.googleusercontent.com/xyz"
    assert "secret-key" not in target  # key 没有出现在返回给客户端的 URL 里
    assert "key=secret-key" in captured["url"]  # 但确实用了 key 去问 Google


@pytest.mark.asyncio
async def test_resolve_google_photo_url_raises_on_non_redirect(monkeypatch):
    from app.api import photos as photos_module
    from app.errors import APIError

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"unexpected": "body"})

    real_async_client = httpx.AsyncClient
    monkeypatch.setattr(
        photos_module.httpx,
        "AsyncClient",
        lambda **kwargs: real_async_client(transport=httpx.MockTransport(handler), **kwargs),
    )

    with pytest.raises(APIError) as exc_info:
        await photos_module._resolve_google_photo_url("places/ChIJ123/photos/abc", 480)
    assert exc_info.value.code == "PROVIDER_TIMEOUT"
