import pytest
from jose import jwt

from app.auth import current_user
from app.config import get_settings
from app.errors import APIError


def test_missing_header_raises_unauthenticated():
    with pytest.raises(APIError) as exc_info:
        current_user(authorization=None)
    assert exc_info.value.code == "UNAUTHENTICATED"
    assert exc_info.value.status_code == 401


def test_malformed_header_raises_unauthenticated():
    with pytest.raises(APIError) as exc_info:
        current_user(authorization="not-a-bearer-token")
    assert exc_info.value.code == "UNAUTHENTICATED"


def test_invalid_token_raises_unauthenticated(monkeypatch):
    monkeypatch.setenv("SUPABASE_JWT_SECRET", "test-secret")
    get_settings.cache_clear()
    with pytest.raises(APIError) as exc_info:
        current_user(authorization="Bearer not-a-real-jwt")
    assert exc_info.value.code == "UNAUTHENTICATED"
    get_settings.cache_clear()


def test_valid_token_returns_sub(monkeypatch):
    monkeypatch.setenv("SUPABASE_JWT_SECRET", "test-secret")
    get_settings.cache_clear()
    user_id = "11111111-1111-1111-1111-111111111111"
    token = jwt.encode(
        {"sub": user_id, "aud": "authenticated"},
        "test-secret",
        algorithm="HS256",
    )
    assert current_user(authorization=f"Bearer {token}") == user_id
    get_settings.cache_clear()


def test_wrong_secret_raises_unauthenticated(monkeypatch):
    monkeypatch.setenv("SUPABASE_JWT_SECRET", "test-secret")
    get_settings.cache_clear()
    token = jwt.encode(
        {"sub": "someone", "aud": "authenticated"},
        "a-different-secret",
        algorithm="HS256",
    )
    with pytest.raises(APIError) as exc_info:
        current_user(authorization=f"Bearer {token}")
    assert exc_info.value.code == "UNAUTHENTICATED"
    get_settings.cache_clear()
