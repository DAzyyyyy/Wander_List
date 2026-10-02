import httpx
from fastapi import Header

from app.config import Settings, get_settings
from app.errors import APIError

_AUTH_TIMEOUT_S = 5.0


def _auth_client(settings: Settings) -> httpx.AsyncClient:
    """调 Supabase Auth 的 client。单独拆出来是为了测试里换成 MockTransport。"""
    return httpx.AsyncClient(
        base_url=settings.supabase_url,
        headers={"apikey": settings.supabase_anon_key or settings.supabase_service_role_key},
        timeout=_AUTH_TIMEOUT_S,
    )


async def current_user(authorization: str | None = Header(default=None)) -> str:
    """校验 Supabase JWT，返回 auth.users.id。见 docs/design/auth/authentication.md。

    不在本地用 SUPABASE_JWT_SECRET 验 HS256：这个项目签发的是 ES256（非对称）token，
    HS256 本地验签会把所有真实用户的 token 拒掉（客户端表现为「登录已过期」）。
    改成调 Supabase 的 /auth/v1/user，任何签名算法都对，和 agent/app/db.py 的 verify_user 一致。
    代价是每个请求多一次网络调用（约 100ms）；以后可换成 JWKS 本地验签。
    """
    if not authorization or not authorization.lower().startswith("bearer "):
        raise APIError(
            "UNAUTHENTICATED", "缺少 Authorization: Bearer <supabase_jwt>", status_code=401
        )

    token = authorization.split(" ", 1)[1].strip()
    if not token:
        raise APIError(
            "UNAUTHENTICATED", "缺少 Authorization: Bearer <supabase_jwt>", status_code=401
        )

    try:
        async with _auth_client(get_settings()) as client:
            resp = await client.get("/auth/v1/user", headers={"Authorization": f"Bearer {token}"})
    except httpx.HTTPError as e:
        # Supabase Auth 连不上不是用户的错，别返回 401，否则客户端会以为登录过期把人登出
        raise APIError(
            "INTERNAL_ERROR", f"校验登录状态失败：{e}", status_code=503, retriable=True
        ) from e

    if resp.status_code != 200:
        raise APIError("UNAUTHENTICATED", "JWT 无效或已过期", status_code=401)

    user_id = resp.json().get("id")
    if not user_id:
        raise APIError("UNAUTHENTICATED", "JWT 里没有用户 id", status_code=401)
    return user_id
