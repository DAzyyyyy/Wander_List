"""Supabase 访问层：service_role 直连 PostgREST（和 backend/app/supabase_client.py 同一种写法）。

service_role 绕过 RLS，所以"这个用户有没有权限操作这个 trip"必须在这里显式检查
（is_member），不能指望数据库挡。
"""

from __future__ import annotations

import asyncio
import os
from dataclasses import dataclass

import httpx


@dataclass(frozen=True)
class SupabaseConfig:
    url: str
    anon_key: str
    service_role_key: str

    @classmethod
    def from_env(cls) -> SupabaseConfig:
        return cls(
            url=os.getenv("SUPABASE_URL", "").rstrip("/"),
            anon_key=os.getenv("SUPABASE_ANON_KEY", ""),
            service_role_key=os.getenv("SUPABASE_SERVICE_ROLE_KEY", ""),
        )


class AuthError(Exception):
    pass


async def verify_user(
    token: str, cfg: SupabaseConfig, client: httpx.AsyncClient | None = None
) -> str:
    """用 Supabase Auth 校验用户 JWT，返回 user_id。

    没有在本地用 JWT secret 验签：这个项目签发的是 ES256（非对称）token，
    HS256 + secret 的本地验签会把所有真实 token 拒掉。调 /auth/v1/user
    对任何签名算法都正确，多一次网络请求（~100ms），相对 LLM 调用可以忽略。
    Phase 2 可换成 JWKS 本地验签省掉这次请求。

    client：线上传共享 client（连接复用）；不传就临时建一个。
    """
    headers = {"apikey": cfg.anon_key, "Authorization": f"Bearer {token}"}
    if client is not None:
        resp = await client.get(f"{cfg.url}/auth/v1/user", headers=headers, timeout=5.0)
    else:
        async with httpx.AsyncClient(timeout=5.0) as own:
            resp = await own.get(f"{cfg.url}/auth/v1/user", headers=headers)
    if resp.status_code != 200:
        raise AuthError("invalid or expired token")
    user_id = resp.json().get("id")
    if not user_id:
        raise AuthError("token has no user id")
    return user_id


class RepoError(Exception):
    """PostgREST 返回非 2xx。带上响应体，否则日志里只有一个 400 看不出原因。"""


def _check(resp: httpx.Response) -> None:
    if resp.is_error:
        raise RepoError(
            f"{resp.request.method} {resp.request.url.path} -> {resp.status_code}: {resp.text[:500]}"
        )


def rest_client_kwargs(cfg: SupabaseConfig) -> dict:
    """PostgREST client 的参数（service_role）。共享 client 和临时 client 用同一套。"""
    return {
        "base_url": f"{cfg.url}/rest/v1",
        "headers": {
            "apikey": cfg.service_role_key,
            "Authorization": f"Bearer {cfg.service_role_key}",
            "Content-Type": "application/json",
        },
        "timeout": 10.0,
    }


class SupabaseRepo:
    def __init__(self, cfg: SupabaseConfig, client: httpx.AsyncClient | None = None) -> None:
        # 外面传进来的 client（共享连接池 / 测试的 MockTransport）由调用方负责关闭
        self._owns_client = client is None
        self._client = client or httpx.AsyncClient(**rest_client_kwargs(cfg))

    async def aclose(self) -> None:
        if self._owns_client:
            await self._client.aclose()

    @property
    def rest(self) -> httpx.AsyncClient:
        """PostgREST 客户端（base_url 已是 /rest/v1，带 service_role），给 B 的 CachingPOIProvider 用。"""
        return self._client

    async def _get(self, path: str, params: dict) -> list[dict]:
        resp = await self._client.get(path, params=params)
        _check(resp)
        return resp.json()

    async def _insert(self, table: str, rows: dict | list) -> list[dict]:
        resp = await self._client.post(
            f"/{table}", json=rows, headers={"Prefer": "return=representation"}
        )
        _check(resp)
        return resp.json()

    async def _delete(self, table: str, params: dict) -> None:
        resp = await self._client.delete(f"/{table}", params=params)
        _check(resp)

    async def _update(self, table: str, params: dict, values: dict) -> None:
        resp = await self._client.patch(f"/{table}", params=params, json=values)
        _check(resp)

    # ---- 读 ----
    async def is_member(self, trip_id: str, user_id: str) -> bool:
        rows = await self._get(
            "/trip_members",
            {"trip_id": f"eq.{trip_id}", "user_id": f"eq.{user_id}", "select": "id"},
        )
        return bool(rows)

    async def get_trip(self, trip_id: str) -> dict | None:
        rows = await self._get("/trips", {"id": f"eq.{trip_id}", "select": "*"})
        return rows[0] if rows else None

    async def get_profile(self, user_id: str) -> dict | None:
        # select=*：migration 015 的 meal_pace / meals_enabled 上线前后都能读。
        # 写死列名的话，列还不存在时 PostgREST 直接 400，整个生成失败
        rows = await self._get("/profiles", {"id": f"eq.{user_id}", "select": "*"})
        return rows[0] if rows else None

    async def get_active_itinerary(self, trip_id: str) -> dict | None:
        rows = await self._get(
            "/itineraries",
            {
                "trip_id": f"eq.{trip_id}",
                "is_active": "eq.true",
                "select": "id,version",
            },
        )
        return rows[0] if rows else None

    async def latest_version(self, trip_id: str) -> int:
        rows = await self._get(
            "/itineraries",
            {
                "trip_id": f"eq.{trip_id}",
                "select": "version",
                "order": "version.desc",
                "limit": "1",
            },
        )
        return rows[0]["version"] if rows else 0

    async def get_run(self, run_id: str) -> dict | None:
        rows = await self._get("/agent_runs", {"id": f"eq.{run_id}", "select": "*"})
        return rows[0] if rows else None

    async def itinerary_for_run(self, run_id: str) -> str | None:
        rows = await self._get("/itineraries", {"agent_run_id": f"eq.{run_id}", "select": "id"})
        return rows[0]["id"] if rows else None

    async def get_itinerary(self, itinerary_id: str) -> dict | None:
        rows = await self._get(
            "/itineraries",
            {"id": f"eq.{itinerary_id}", "select": "id,trip_id,is_active,agent_run_id"},
        )
        return rows[0] if rows else None

    async def list_items(self, itinerary_id: str) -> list[dict]:
        return await self._get(
            "/itinerary_items",
            {
                "itinerary_id": f"eq.{itinerary_id}",
                "select": "*",
                "order": "day_index.asc,sort_order.asc",
            },
        )

    async def get_cached_poi(self, provider: str, poi_id: str) -> dict | None:
        rows = await self._get(
            "/poi_cache",
            {
                "provider": f"eq.{provider}",
                "poi_id": f"eq.{poi_id}",
                "select": "payload",
                "limit": "1",
            },
        )
        return rows[0]["payload"] if rows else None

    async def get_cached_payloads(self, provider: str, poi_ids: list[str]) -> dict[str, dict]:
        """批量读 poi_cache 的 payload（不看 expires_at：标记判断过就一直有效）。"""
        if not poi_ids:
            return {}
        quoted = ",".join('"' + i.replace('"', "") + '"' for i in poi_ids)
        rows = await self._get(
            "/poi_cache",
            {"provider": f"eq.{provider}", "poi_id": f"in.({quoted})", "select": "poi_id,payload"},
        )
        return {r["poi_id"]: r["payload"] for r in rows}

    # ---- 写 ----
    async def update_cached_payload(self, provider: str, poi_id: str, payload: dict) -> None:
        await self._update(
            "poi_cache",
            {"provider": f"eq.{provider}", "poi_id": f"eq.{poi_id}"},
            {"payload": payload},
        )

    async def update_item(
        self, item_id: str, values: dict, *, returning: bool = False
    ) -> dict | None:
        """returning=True 时同一个请求带回更新后的整行（含触发器改的 updated_at），省掉再查一次。"""
        if not returning:
            await self._update("itinerary_items", {"id": f"eq.{item_id}"}, values)
            return None
        resp = await self._client.patch(
            "/itinerary_items",
            params={"id": f"eq.{item_id}"},
            json=values,
            headers={"Prefer": "return=representation"},
        )
        _check(resp)
        rows = resp.json()
        return rows[0] if rows else None

    async def insert_item(self, row: dict) -> dict:
        return (await self._insert("itinerary_items", row))[0]

    async def insert_items(self, rows: list[dict]) -> list[dict]:
        """批量插入。PostgREST 要求一批里每行的 key 完全一样（否则 PGRST102），
        replan 里景点行和用餐行的列不同，所以按 key 集合分组，每组一个请求、组间并发。"""
        if not rows:
            return []
        groups: dict[tuple[str, ...], list[dict]] = {}
        for row in rows:
            groups.setdefault(tuple(sorted(row)), []).append(row)
        results = await asyncio.gather(
            *(self._insert("itinerary_items", group) for group in groups.values())
        )
        return [row for result in results for row in result]

    async def delete_item(self, item_id: str) -> None:
        await self._delete("itinerary_items", {"id": f"eq.{item_id}"})

    async def delete_items(self, item_ids: list[str]) -> None:
        if item_ids:
            await self._delete("itinerary_items", {"id": f"in.({','.join(item_ids)})"})

    async def create_run(self, trip_id: str, kind: str = "generate") -> str:
        rows = await self._insert(
            "agent_runs",
            {
                "trip_id": trip_id,
                "kind": kind,
                "model": "pending",
                "prompt_version": "pending",
                "success": False,
                "error_code": "running",
            },
        )
        return rows[0]["id"]

    async def cache_pois(self, rows: list[dict]) -> None:
        """只插入 poi_cache 里还没有的 POI，已有的不覆盖（见 candidates.poi_cache_rows）。"""
        if not rows:
            return
        resp = await self._client.post(
            "/poi_cache",
            json=rows,
            headers={"Prefer": "resolution=ignore-duplicates,return=minimal"},
        )
        _check(resp)

    async def update_run(self, run_id: str, values: dict) -> None:
        await self._update("agent_runs", {"id": f"eq.{run_id}"}, values)

    async def save_itinerary(
        self,
        trip_id: str,
        run_id: str,
        generated_by: str,
        item_rows_for,
        estimate: dict | None = None,
    ) -> str:
        """写新版本行程。PostgREST 没有跨请求事务，所以按"先写后切换"的顺序：

        1. 以 is_active=false 插入新 itinerary 和全部 items
        2. 全部成功后，才把旧版本置为 false、新版本置为 true
        中途失败只会留下一条不活跃的草稿（并尽力删掉），不影响用户看到的现有行程。

        item_rows_for(itinerary_id) -> list[dict]，因为 items 要引用新 itinerary 的 id。
        """
        version = await self.latest_version(trip_id) + 1
        itin = await self._insert(
            "itineraries",
            {
                "trip_id": trip_id,
                "version": version,
                "is_active": False,
                "generated_by": generated_by,
                "agent_run_id": run_id,
                **(estimate or {}),  # est_total_cents / est_breakdown（Task 2.10）
            },
        )
        itinerary_id = itin[0]["id"]
        try:
            rows = item_rows_for(itinerary_id)
            if rows:
                await self._insert("itinerary_items", rows)
        except Exception:
            try:
                await self._delete("itineraries", {"id": f"eq.{itinerary_id}"})
            except RepoError:
                pass
            raise

        await self._update(
            "itineraries",
            {"trip_id": f"eq.{trip_id}", "is_active": "eq.true"},
            {"is_active": False},
        )
        await self._update("itineraries", {"id": f"eq.{itinerary_id}"}, {"is_active": True})
        return itinerary_id
