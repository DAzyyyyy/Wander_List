from fastapi.testclient import TestClient

from app.main import app


def test_web_origins_can_send_authenticated_requests():
    client = TestClient(app)
    for origin in (
        "https://wanderlist-web-gamma.vercel.app",
        "https://wanderlist-umber.vercel.app",
        # Qmuse 给每个作品分配的子域名不固定，预览运行时实际用的域名（比如
        # renderstatic.qmuse.pub）跟地址栏显示的域名也可能不是同一个，所以
        # 这里特意测两个不一样的 qmuse.pub 子域，确认是用正则放行整个域，
        # 不是只写死某一个具体子域。
        "https://f00bj70u5d46.app.qmuse.pub",
        "https://renderstatic.qmuse.pub",
    ):
        response = client.options(
            "/api/trips" if "Backend" in app.title else "/api/itinerary/generate",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "authorization,content-type",
            },
        )
        assert response.status_code == 200
        assert response.headers["access-control-allow-origin"] == origin


def test_untrusted_origin_is_not_allowed():
    response = TestClient(app).options(
        "/api/trips",
        headers={
            "Origin": "https://untrusted.example",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert response.status_code == 400
    assert "access-control-allow-origin" not in response.headers


def test_lookalike_qmuse_domain_without_dot_separator_is_not_allowed():
    # "evilqmuse.pub" 不是 qmuse.pub 的子域，不能因为字符串里"包含" qmuse.pub
    # 这几个字符就被正则误判放行。
    response = TestClient(app).options(
        "/api/trips",
        headers={
            "Origin": "https://evilqmuse.pub",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert response.status_code == 400
    assert "access-control-allow-origin" not in response.headers
