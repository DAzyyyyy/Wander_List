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
from tests.test_replan import ITIN_ID, OWNER, SEED, STRANGER, FakeNearby, FakeRepo, ppoi, rpoi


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


# ---- 11-16 西安测试：「第一天 3 点才到」被理解成清空；也不会自己加景点 ----------------------


def stops(db, day):
    return [r for r in editable(db, day) if r["kind"] == "poi"]


def starts(db, day):
    return [r["start_time"][:5] for r in editable(db, day)]


def test_late_arrival_keeps_the_afternoon_and_records_it(env):
    client, db, state = env
    before = {r["id"] for r in stops(db, 1)}
    state["llm"] = FakeLLM(
        {
            "reply": "好的，第一天下午再开始。",
            "actions": [{"op": "start_after", "day": 1, "start_time": "15:00"}],
        }
    )
    r = say(client, "第一天下午3点才到", day_index=1)
    assert r.status_code == 200, r.json()
    act = r.json()["actions"][0]
    assert act["ok"] and act["op"] == "start_after"
    marker = [x for x in db["items"] if x["day_index"] == 1 and x["kind"] == "transit"]
    assert len(marker) == 1 and marker[0]["title"] == "抵达成都"
    assert marker[0]["start_time"][:5] == "15:00"
    assert all(t >= "15:00" for t in starts(db, 1))  # 上午的安排不在了，午饭也没了
    assert stops(db, 1), "下午能排的还留着，不是整天清空"
    gone = before - {x["id"] for x in stops(db, 1)}
    assert gone and "时间不够，去掉了" in r.json()["reply"]


def test_later_edits_on_that_day_stay_after_arrival(env):
    client, db, state = env
    state["llm"] = FakeLLM(
        {"reply": "好", "actions": [{"op": "start_after", "day": 1, "start_time": "13:00"}]},
        {"reply": "好", "actions": [{"op": "remove", "ref": "D1-1"}]},
    )
    assert say(client, "1点到", day_index=1).status_code == 200
    assert len(stops(db, 1)) >= 2
    assert say(client, "第一站不去了", day_index=1).status_code == 200
    assert all(t >= "13:00" for t in starts(db, 1))  # 重排也不会挪回上午


def test_arriving_twice_moves_the_marker_instead_of_adding_another(env):
    client, db, state = env
    act = lambda t: {"reply": "好", "actions": [{"op": "start_after", "day": 2, "start_time": t}]}
    state["llm"] = FakeLLM(act("12:00"), act("14:00"))
    say(client, "中午到", day_index=2)
    say(client, "改成两点到", day_index=2)
    marker = [x for x in db["items"] if x["day_index"] == 2 and x["kind"] == "transit"]
    assert len(marker) == 1 and marker[0]["start_time"][:5] == "14:00"


def test_leave_by_trims_the_evening(env):
    client, db, state = env
    state["llm"] = FakeLLM(
        {
            "reply": "好的，最后一天早点收。",
            "actions": [{"op": "leave_by", "day": 3, "start_time": "13:00"}],
        }
    )
    r = say(client, "最后一天两点半去机场", day_index=3)
    assert r.json()["actions"][0]["ok"], r.json()
    assert all(r["end_time"][:5] <= "13:00" for r in editable(db, 3))
    marker = [x for x in db["items"] if x["day_index"] == 3 and x["kind"] == "transit"]
    assert marker[0]["title"] == "离开成都"


def test_add_fills_an_empty_afternoon_with_a_nearby_sight(env):
    client, db, state = env
    late = stops(db, 3)[-1]
    post_remove = FakeLLM({"reply": "好", "actions": [{"op": "remove", "ref": "D3-5"}]})
    state["llm"] = post_remove
    say(client, "最后那个不去了", day_index=3)
    assert all(x["id"] != late["id"] for x in db["items"])
    center = stops(db, 3)[0]
    state["provider"] = FakeNearby(
        [ppoi("new-park", lat=center["lat"] + 0.003, lng=center["lng"], name="浣花溪公园")]
    )
    state["llm"] = FakeLLM(
        {"reply": "给你再加一个地方逛逛。", "actions": [{"op": "add", "day": 3}]}
    )
    r = say(client, "下午太空了，再加点", day_index=3)
    act = r.json()["actions"][0]
    assert act["ok"] and act["added"] == ["浣花溪公园"], r.json()
    assert "加上了：浣花溪公园" in r.json()["reply"]
    assert any(x.get("poi_id") == "new-park" and x["day_index"] == 3 for x in db["items"])


def test_add_with_nothing_nearby_fails_gracefully(env):
    client, _, state = env
    state["llm"] = FakeLLM({"reply": "好", "actions": [{"op": "add", "day": 2}]})
    r = say(client, "再加点", day_index=2)
    assert r.status_code == 200
    assert r.json()["actions"][0]["ok"] is False and "没改成" in r.json()["reply"]


def test_add_dinner_searches_restaurants_and_updates_the_meal(env):
    client, db, state = env
    state["provider"] = FakeNearby(
        [rpoi("dinner", name="长安大排档", rating=4.8)]
    )
    state["llm"] = FakeLLM(
        {
            "reply": "帮你尝试安排一顿晚餐。",
            # 即使模型漏了 meal，服务端也应从用户原话确定这是晚餐，不是景点。
            "actions": [{"op": "add", "day": 1}],
        }
    )

    r = say(client, "晚饭安排一个，附近随便一家餐厅都行", day_index=1)

    assert r.status_code == 200, r.json()
    action = r.json()["actions"][0]
    assert action["ok"] and action["added"] == ["长安大排档"]
    assert state["provider"].calls == [(2000, "restaurant", 4.0)]
    dinner = next(
        row for row in db["items"]
        if row["day_index"] == 1 and row["kind"] == "meal" and row["title"].startswith("晚餐")
    )
    assert dinner["title"] == "晚餐 · 长安大排档"
    assert dinner["poi_id"] == "dinner"


def test_failed_meal_add_does_not_claim_it_was_arranged(env):
    client, _, state = env
    state["llm"] = FakeLLM(
        {
            "reply": "今天晚餐已帮你安排上了。",
            "actions": [{"op": "add", "day": 1, "meal": "dinner"}],
        }
    )

    r = say(client, "晚饭安排一个", day_index=1)

    assert r.status_code == 200
    body = r.json()
    assert body["actions"][0]["ok"] is False
    assert "这次没有修改行程" in body["reply"]
    assert "已帮你安排" not in body["reply"]
    assert "没改成" in body["reply"]


def test_view_shows_day_window_to_the_model(env):
    client, _, state = env
    state["llm"] = llm = FakeLLM(
        {"reply": "好", "actions": [{"op": "start_after", "day": 1, "start_time": "15:00"}]},
        {"reply": "好", "actions": []},
    )
    say(client, "3点到", day_index=1)
    say(client, "现在第一天几点开始", day_index=1)
    day1 = llm.payloads[1]["itinerary"][0]
    assert day1["day"] == 1 and day1["starts_after"] == "15:00"
