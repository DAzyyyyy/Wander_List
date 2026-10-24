"""进程级共享的 httpx.AsyncClient：连接池跨请求复用，省掉每次请求的 TCP + TLS 握手。

之前每个请求都新建 client（Supabase REST、Supabase Auth、高德 / Google 各一个），
Cloud Run（asia-east1）到 Supabase（新加坡）和高德每次新连接都要多 2~3 个 RTT。
replan 一次要打十来个请求，握手本身就占了几百毫秒。

只在线上请求路径用（app/api/itinerary.py 的依赖里取）。测试会整体替换这些依赖，
本地 CLI（python -m app.graph.candidates）也不经过这里，还是各自建 client。
关闭在 app/main.py 的 lifespan 里统一做。
"""

from __future__ import annotations

import httpx

# 同一 host 的并发：replan 读库一次最多 4 个并发，写库最多 5 个；generate 后台也共用
_LIMITS = httpx.Limits(max_connections=20, max_keepalive_connections=10, keepalive_expiry=60)

_clients: dict[str, httpx.AsyncClient] = {}


def shared_client(name: str, **kwargs) -> httpx.AsyncClient:
    """按名字取共享 client，第一次用到时才创建。同名的后续调用忽略 kwargs。"""
    client = _clients.get(name)
    if client is None or client.is_closed:
        kwargs.setdefault("limits", _LIMITS)
        client = httpx.AsyncClient(**kwargs)
        _clients[name] = client
    return client


async def close_all() -> None:
    clients = list(_clients.values())
    _clients.clear()
    for client in clients:
        await client.aclose()
