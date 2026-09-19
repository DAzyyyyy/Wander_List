from fastapi import Header
from jose import JWTError, jwt

from app.config import get_settings
from app.errors import APIError


def current_user(authorization: str | None = Header(default=None)) -> str:
    """校验 Supabase JWT，返回 auth.users.id（sub claim）。见 docs/design/auth/authentication.md。"""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise APIError("UNAUTHENTICATED", "缺少 Authorization: Bearer <supabase_jwt>", status_code=401)

    token = authorization.split(" ", 1)[1].strip()
    settings = get_settings()
    try:
        payload = jwt.decode(
            token,
            settings.supabase_jwt_secret,
            algorithms=["HS256"],
            audience="authenticated",
        )
    except JWTError:
        raise APIError("UNAUTHENTICATED", "JWT 无效或已过期", status_code=401)

    return payload["sub"]
