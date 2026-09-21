from collections.abc import AsyncIterator

import httpx

from app.config import get_settings


def _build_client() -> httpx.AsyncClient:
    """service_role 直连 PostgREST，绕过 RLS。见 docs/design/auth/authentication.md：
    Agent 服务本地验签拿到 user_id 后，用 service_role 写库，不依赖 Postgres 端的 auth.uid()。
    """
    settings = get_settings()
    return httpx.AsyncClient(
        base_url=f"{settings.supabase_url}/rest/v1",
        headers={
            "apikey": settings.supabase_service_role_key,
            "Authorization": f"Bearer {settings.supabase_service_role_key}",
            "Content-Type": "application/json",
        },
        timeout=10.0,
    )


async def get_supabase() -> AsyncIterator[httpx.AsyncClient]:
    client = _build_client()
    try:
        yield client
    finally:
        await client.aclose()
