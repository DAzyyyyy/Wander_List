from fastapi.testclient import TestClient

from app.main import app


def test_web_origins_can_send_authenticated_requests():
    client = TestClient(app)
    for origin in (
        "https://wanderlist-web-gamma.vercel.app",
        "https://f00bj70u5d46.app.qmuse.pub",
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
