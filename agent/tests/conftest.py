"""全局测试设置。"""

import pytest


@pytest.fixture(autouse=True)
def _no_real_weather(monkeypatch):
    """生成行程的测试不发真实天气请求：CI 能联网时，真实预报会让结果不确定，还拖慢测试。

    tests/test_weather.py 直接测 app.weather 和 fetch_weather 节点，不受影响。
    """

    async def none(*_args, **_kwargs):
        return {}

    monkeypatch.setattr("app.api.itinerary.trip_weather", none)
