import httpx
import pytest

from app import auth
from app.auth import current_user
from app.config import get_settings
from app.errors import APIError

USER_ID = "11111111-1111-1111-1111-111111111111"


@pytest.fixture
def supabase_auth(monkeypatch):
    """把 Supabase Auth 换成假的：handler 决定 /auth/v1/user 返回什么，calls 记录收到的请求。"""
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_ANON_KEY", "anon-key")
    get_settings.cache_clear()

    state = {"handler": None, "calls": []}

    def handler(request: httpx.Request) -> httpx.Response:
        state["calls"].append(request)
        return state["handler"](request)

    def fake_client(settings):
        return httpx.AsyncClient(
            base_url=settings.supabase_url,
            headers={"apikey": settings.supabase_anon_key},
            transport=httpx.MockTransport(handler),
        )

    monkeypatch.setattr(auth, "_auth_client", fake_client)
    yield state
    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_missing_header_raises_unauthenticated():
    with pytest.raises(APIError) as exc_info:
        await current_user(authorization=None)
    assert exc_info.value.code == "UNAUTHENTICATED"
    assert exc_info.value.status_code == 401


@pytest.mark.asyncio
async def test_malformed_header_raises_unauthenticated():
    with pytest.raises(APIError) as exc_info:
        await current_user(authorization="not-a-bearer-token")
    assert exc_info.value.code == "UNAUTHENTICATED"


@pytest.mark.asyncio
async def test_empty_bearer_raises_without_calling_supabase(supabase_auth):
    with pytest.raises(APIError) as exc_info:
        await current_user(authorization="Bearer   ")
    assert exc_info.value.code == "UNAUTHENTICATED"
    assert supabase_auth["calls"] == []


@pytest.mark.asyncio
async def test_valid_token_returns_user_id(supabase_auth):
    supabase_auth["handler"] = lambda req: httpx.Response(200, json={"id": USER_ID})

    assert await current_user(authorization="Bearer es256-token") == USER_ID

    (req,) = supabase_auth["calls"]
    assert req.url.path == "/auth/v1/user"
    assert req.headers["Authorization"] == "Bearer es256-token"
    assert req.headers["apikey"] == "anon-key"


@pytest.mark.asyncio
async def test_rejected_token_raises_unauthenticated(supabase_auth):
    supabase_auth["handler"] = lambda req: httpx.Response(401, json={"msg": "invalid JWT"})
    with pytest.raises(APIError) as exc_info:
        await current_user(authorization="Bearer expired-token")
    assert exc_info.value.code == "UNAUTHENTICATED"
    assert exc_info.value.status_code == 401


@pytest.mark.asyncio
async def test_response_without_id_raises_unauthenticated(supabase_auth):
    supabase_auth["handler"] = lambda req: httpx.Response(200, json={})
    with pytest.raises(APIError) as exc_info:
        await current_user(authorization="Bearer weird-token")
    assert exc_info.value.code == "UNAUTHENTICATED"


@pytest.mark.asyncio
async def test_supabase_unreachable_is_retriable_not_unauthenticated(supabase_auth):
    def boom(req):
        raise httpx.ConnectError("connection refused", request=req)

    supabase_auth["handler"] = boom
    with pytest.raises(APIError) as exc_info:
        await current_user(authorization="Bearer some-token")
    # 不能返回 401，否则 iOS 会以为登录过期把用户登出
    assert exc_info.value.code == "INTERNAL_ERROR"
    assert exc_info.value.status_code == 503
    assert exc_info.value.retriable is True
