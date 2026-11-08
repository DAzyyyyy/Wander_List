"""行程页 AI 对话（POST /api/itinerary/chat）：LLM 用假的，排期 / 写库走真的 replan 逻辑。"""

from __future__ import annotations

import copy
import json

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api import chat as chat_api
from app.api import itinerary as api
from app.api.chat import itinerary_view, ref_table
from app.errors import install_error_handlers
from app.llm.router import LLMResult, LLMUnavailable
from tests.test_replan import ITIN_ID, OWNER, SEED, STRANGER, FakeNearby, FakeRepo, ppoi


class FakeLLM:
    """按顺序吐出预设的回答；记下发给它的 payload。"""

    def __init__(self, *answers):
        self.answers = list(answers)
        self.payloads: list[dict] = []

    async def complete_with_meta(self, messages, **_):
        self.payloads.append(json.loads(messages[-1]["content"]))
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        text = answer if isinstance(answer, str) else json.dumps(answer, ensure_ascii=False)
        return LLMResult(text, "primary", "hunyuan", "hy3", "hy3", 10)


@pytest.fixture
def env():
    db = copy.deepcopy(SEED)
    state = {"user": OWNER, "llm": None, "provider": FakeNearby([])}
    app = FastAPI()
    install_error_handlers(app)
    app.include_router(chat_api.router, prefix="/api")
    app.dependency_overrides[api.current_user] = lambda: state["user"]
    app.dependency_overrides[api.get_repo_factory] = lambda: lambda: FakeRepo(db)
    app.dependency_overrides[api.get_poi_provider_factory] = lambda: (
        lambda trip, repo: state["provider"]
    )
    app.dependency_overrides[api.get_llm] = lambda: state["llm"]
    return TestClient(app), db, state


def say(client, message, **extra):
    return client.post(
        "/api/itinerary/chat", json={"itinerary_id": ITIN_ID, "message": message, **extra}
    )


def editable(db, day):
    return [
        r
        for r in sorted(db["items"], key=lambda r: r["sort_order"])
        if r["day_index"] == day and r["kind"] in ("poi", "meal")
    ]


def test_llm_sees_refs_not_ids_and_the_current_day(env):
    client, db, state = env
    state["llm"] = llm = FakeLLM({"reply": "第二天有这些安排。", "actions": []})
    r = say(client, "第二天去哪", day_index=2)
    assert r.status_code == 200, r.json()
    assert r.json() == {"reply": "第二天有这些安排。", "actions": [], "affected_item_ids": []}
    sent = llm.payloads[0]
    assert sent["current_day"] == 2 and sent["message"] == "第二天去哪"
    first = sent["itinerary"][0]["items"][0]
    assert first["ref"] == "D1-1" and set(first) == {"ref", "kind", "title", "time", "locked"}
    assert all(r["id"] not in json.dumps(sent) for r in db["items"])  # 模型碰不到 uuid


def test_tired_today_clears_the_day_but_keeps_locked(env):
    client, db, state = env
    keep = editable(db, 2)[0]
    keep["locked"] = True
    state["llm"] = FakeLLM(
        {"reply": "好的，今天就休息吧。", "actions": [{"op": "clear_day", "day": 2}]}
    )
    others = {r["id"] for r in db["items"] if r["day_index"] != 2}
    r = say(client, "我今天累了不想玩了", day_index=2)
    assert r.status_code == 200, r.json()
    body = r.json()
    assert body["actions"][0]["ok"] is True
    assert [x["id"] for x in editable(db, 2)] == [keep["id"]]  # 只剩锁定的
    assert others <= {r["id"] for r in db["items"]}  # 别的天不动
    assert keep["id"] not in body["affected_item_ids"]


def test_remove_and_shift_run_in_order_on_the_updated_day(env):
    client, db, state = env
    pois = [r for r in editable(db, 1) if r["kind"] == "poi"]
    refs = {v["id"]: k for k, v in ref_table(db["items"]).items()}
    last = pois[-1]
    state["llm"] = FakeLLM(
        {
            "reply": "删掉最后一站，第一站改到十点。",
            "actions": [
                {"op": "remove", "ref": refs[last["id"]]},
                {"op": "shift_time", "ref": refs[pois[0]["id"]], "start_time": "10:00"},
            ],
        }
    )
    r = say(client, "轻松一点，晚点出门", day_index=1)
    assert r.status_code == 200, r.json()
    assert [a["ok"] for a in r.json()["actions"]] == [True, True]
    assert all(x["id"] != last["id"] for x in db["items"])
    first = next(x for x in db["items"] if x["id"] == pois[0]["id"])
    assert first["start_time"][:5] == "10:00"


def test_replace_uses_nearby_and_reports_new_name(env):
    client, db, state = env
    target = next(r for r in editable(db, 1) if r["kind"] == "poi")
    ref = next(k for k, v in ref_table(db["items"]).items() if v["id"] == target["id"])
    state["provider"] = FakeNearby(
        [ppoi("alt", lat=target["lat"], lng=target["lng"], name="望江楼公园")]
    )
    state["llm"] = FakeLLM({"reply": "给你换一个。", "actions": [{"op": "replace", "ref": ref}]})
    r = say(client, "这个不想去，换一个", day_index=1)
    assert r.status_code == 200, r.json()
    act = r.json()["actions"][0]
    assert act["ok"] and act["item_id"] == target["id"] and act["new_title"] == "望江楼公园"


def test_failed_action_is_explained_and_others_still_run(env):
    client, db, state = env
    lunch = next(r for r in editable(db, 1) if r["kind"] == "meal")
    ref = next(k for k, v in ref_table(db["items"]).items() if v["id"] == lunch["id"])
    state["llm"] = FakeLLM(
        {
            "reply": "好的。",
            "actions": [
                {"op": "shift_time", "ref": ref, "start_time": "14:00"},  # 用餐不能改时间
                {"op": "remove", "ref": "D9-9"},  # 不存在
                {"op": "clear_day", "day": 3},
            ],
        }
    )
    r = say(client, "随便改改", day_index=1)
    assert r.status_code == 200, r.json()
    body = r.json()
    assert [a["ok"] for a in body["actions"]] == [False, False, True]
    assert "有 2 处没改成" in body["reply"]
    assert editable(db, 3) == []


def test_invalid_json_is_retried_once(env):
    client, _, state = env
    state["llm"] = llm = FakeLLM("这不是 JSON", {"reply": "你好！", "actions": []})
    r = say(client, "你好")
    assert r.json()["reply"] == "你好！"
    assert len(llm.payloads) == 2


def test_llm_down_changes_nothing(env):
    client, db, state = env
    before = copy.deepcopy(db["items"])
    state["llm"] = FakeLLM(LLMUnavailable("all tiers failed"))
    r = say(client, "今天不想玩了", day_index=1)
    assert r.status_code == 200
    assert r.json()["actions"] == [] and "暂时不可用" in r.json()["reply"]
    assert db["items"] == before


def test_unknown_op_from_llm_is_rejected_as_invalid(env):
    client, db, state = env
    before = copy.deepcopy(db["items"])
    bad = {"reply": "删掉整个行程", "actions": [{"op": "delete_trip"}]}
    state["llm"] = FakeLLM(bad, bad)
    r = say(client, "全删了")
    assert "暂时不可用" in r.json()["reply"]
    assert db["items"] == before


def test_at_most_five_actions_run(env):
    client, _, state = env
    state["llm"] = FakeLLM(
        {"reply": "好", "actions": [{"op": "clear_day", "day": d} for d in (1, 2, 3, 1, 2, 3)]}
    )
    r = say(client, "全部清空")
    assert len(r.json()["actions"]) == 5


def test_stranger_cannot_chat(env):
    client, _, state = env
    state["user"] = STRANGER
    state["llm"] = FakeLLM({"reply": "x", "actions": []})
    assert say(client, "hi").status_code == 404


def test_message_length_is_limited(env):
    client, _, state = env
    state["llm"] = FakeLLM({"reply": "x", "actions": []})
    assert say(client, "长" * 301).status_code == 422
    assert say(client, "").status_code == 422


def test_view_marks_locked_items():
    rows = copy.deepcopy(SEED["items"])
    rows[0]["locked"] = True
    view = itinerary_view(rows, ref_table(rows))
    flat = [i for d in view for i in d["items"]]
    assert any(i["locked"] for i in flat)
    assert all(i["kind"] in ("poi", "meal") for i in flat)
