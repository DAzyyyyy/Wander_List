"""行程页 AI 对话（POST /api/itinerary/chat）：LLM 用假的，排期 / 写库走真的 replan 逻辑。"""

from __future__ import annotations

import copy
import json

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api import chat as chat_api
from app.api import itinerary as api
from app.api.chat import compose_reply, itinerary_view, ref_table
from app.errors import install_error_handlers
from app.llm.router import LLMResult, LLMUnavailable
from tests.test_replan import (
    ITIN_ID,
    OWNER,
    RUN_ID,
    SEED,
    STRANGER,
    FakeNearby,
    FakeRepo,
    ppoi,
    rpoi,
)


class FakeLLM:
    """按顺序吐出预设的回答；记下发给它的 payload。"""

    def __init__(self, *answers):
        self.answers = list(answers)
        self.payloads: list[dict] = []

    async def complete_with_meta(self, messages, **_):
        self.payloads.append(json.loads(messages[-1]["content"]))
        # 预设的回答用完了：第 2 轮（有操作失败时）当作「没有别的办法」
        answer = self.answers.pop(0) if self.answers else {"reply": "", "actions": []}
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


def test_english_language_reaches_llm_and_uses_english_fallback(env):
    client, _db, state = env
    state["llm"] = llm = FakeLLM({"reply": "I can help with that.", "actions": []})
    r = say(client, "Move the first stop later", day_index=1, language="en")
    assert r.status_code == 200, r.json()
    assert r.json()["reply"] == "I can help with that."
    assert llm.payloads[0]["language"] == "en"
    assert compose_reply("", [{"ok": True}], [], [], language="en").startswith("Done")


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
    act = lambda t: {"reply": "好", "actions": [{"op": "start_after", "day": 1, "start_time": t}]}
    state["llm"] = FakeLLM(act("12:00"), act("14:00"))
    say(client, "中午到", day_index=1)
    say(client, "改成两点到", day_index=1)
    marker = [x for x in db["items"] if x["day_index"] == 1 and x["kind"] == "transit"]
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
    state["provider"] = FakeNearby([rpoi("dinner", name="长安大排档", rating=4.8)])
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
    assert state["provider"].calls[0] == (2000, "restaurant", 4.0)  # 之后是给占位午餐找餐厅
    dinner = next(
        row
        for row in db["items"]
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


# ==== 11-20 真机测试 ====================================================================
# 11-20 真机测试里 AI 对话做不到 / 做错的几件事：
#
# 1a 跨天挪动、互换；1b 点名换成某个地方、排不下时腾位置、失败后换个做法再试；
# 1c「3 点才到，只保留晚饭」→ 晚饭真的保留；
# 2  改完以后饭点有具体餐厅；
# 3 「全部往晚移」不再每天插一张「抵达」卡，也不会把晚饭挤掉。


def ref_of(db, title):
    from app.api.chat import ref_table

    return next(k for k, v in ref_table(db["items"]).items() if v["title"] == title)


def row(db, title):
    return next(r for r in db["items"] if r["title"] == title)


def meals(db, day):
    return [r["title"].split(" · ")[0] for r in editable(db, day) if r["kind"] == "meal"]


def cards(db):
    return [r for r in db["items"] if r["kind"] == "transit"]


# ---- 1c：只保留晚饭 ----------------------------------------------------------------


def test_late_arrival_keep_only_dinner_really_keeps_dinner(env):
    client, db, state = env
    state["llm"] = FakeLLM(
        {
            "reply": "第一天 4 点开始，只留晚饭。",
            "actions": [
                {"op": "start_after", "day": 1, "start_time": "16:00"},
                {"op": "clear_day", "day": 1, "keep_meals": ["dinner"]},
            ],
        }
    )
    r = say(client, "第一天下午3点才到，只保留晚饭", day_index=1)
    assert r.status_code == 200, r.json()
    assert [a["ok"] for a in r.json()["actions"]] == [True, True]
    assert stops(db, 1) == [] and meals(db, 1) == ["晚餐"]
    assert "排不下" not in r.json()["reply"]


def test_dinner_survives_a_reflow_of_a_day_with_no_sights(env):
    """根因：景点删光以后再重排这一天，排期一顿饭都不给，原来的晚饭行被删。"""
    client, db, state = env
    state["llm"] = FakeLLM(
        {"reply": "好", "actions": [{"op": "clear_day", "day": 2, "keep_meals": ["dinner"]}]},
        {"reply": "好", "actions": [{"op": "start_after", "day": 2, "start_time": "15:00"}]},
    )
    say(client, "第二天只留晚饭", day_index=2)
    r = say(client, "第二天下午三点再出门", day_index=2)
    assert r.json()["actions"][0]["ok"], r.json()
    assert meals(db, 2) == ["晚餐"]


# ---- 1a：跨天挪动、互换 ----------------------------------------------------------------


def test_move_keeps_the_row_and_reschedules_both_days(env):
    client, db, state = env
    target = row(db, "文殊院")
    state["llm"] = FakeLLM(
        {"reply": "挪过去了。", "actions": [{"op": "move", "ref": ref_of(db, "文殊院"), "day": 3}]}
    )
    r = say(client, "把文殊院挪到第三天", day_index=1)
    assert r.status_code == 200, r.json()
    moved = row(db, "文殊院")
    assert moved["id"] == target["id"] and moved["day_index"] == 3  # 同一行，卡片不闪
    assert "文殊院" not in [x["title"] for x in stops(db, 1)]
    assert "挪到了第 3 天" in r.json()["reply"]
    assert target["id"] in r.json()["affected_item_ids"]
    assert "晚餐" in meals(db, 3)  # 目标那天挤一挤，晚饭还在


def test_swap_two_stops_across_days(env):
    client, db, state = env
    a, b = row(db, "文殊院"), row(db, "青羊宫")
    state["llm"] = FakeLLM(
        {
            "reply": "换好了。",
            "actions": [{"op": "swap", "ref": ref_of(db, "文殊院"), "ref2": ref_of(db, "青羊宫")}],
        }
    )
    day_a, day_b = a["day_index"], b["day_index"]
    assert day_a != day_b
    r = say(client, "文殊院和青羊宫换一下", day_index=1)
    assert r.json()["actions"][0]["ok"], r.json()
    assert row(db, "文殊院")["day_index"] == day_b and row(db, "青羊宫")["day_index"] == day_a
    assert {row(db, "文殊院")["id"], row(db, "青羊宫")["id"]} == {a["id"], b["id"]}


def test_move_a_locked_stop_says_how_to_unlock(env):
    client, db, state = env
    row(db, "文殊院")["locked"] = True
    state["llm"] = FakeLLM(
        {"reply": "好", "actions": [{"op": "move", "ref": ref_of(db, "文殊院"), "day": 2}]}
    )
    r = say(client, "文殊院挪到第二天", day_index=1)
    assert r.json()["actions"][0]["ok"] is False
    assert "解锁" in r.json()["reply"] and row(db, "文殊院")["day_index"] == 1


# ---- 1b：点名换成某个地方 / 加上某个地方 ---------------------------------------------------


def test_replace_with_a_named_place_updates_in_place(env):
    client, db, state = env
    target = row(db, "文殊院")
    state["provider"] = FakeNearby(
        [], named={"大慈寺": [ppoi("dacisi", lat=30.657, lng=104.081, name="大慈寺")]}
    )
    state["llm"] = FakeLLM(
        {
            "reply": "换成大慈寺。",
            "actions": [{"op": "replace_with", "ref": ref_of(db, "文殊院"), "name": "大慈寺"}],
        }
    )
    r = say(client, "文殊院换成大慈寺", day_index=1)
    act = r.json()["actions"][0]
    assert act["ok"] and act["new_title"] == "大慈寺", r.json()
    new = next(x for x in db["items"] if x["id"] == target["id"])
    assert new["poi_id"] == "dacisi" and new["title"] == "大慈寺"


def test_add_named_on_a_full_day_makes_room_and_says_so(env):
    client, db, state = env
    before = {x["title"] for x in stops(db, 2)}
    jinsha = ppoi("jinsha", lat=30.681, lng=104.013, name="金沙遗址博物馆")
    jinsha = jinsha.model_copy(update={"avg_duration_min": 240})  # 4 小时，原样排不下
    state["provider"] = FakeNearby([], named={"金沙遗址": [jinsha]})
    state["llm"] = FakeLLM(
        {"reply": "加上金沙。", "actions": [{"op": "add_named", "day": 2, "name": "金沙遗址"}]}
    )
    r = say(client, "第二天一定要去金沙遗址", day_index=2)
    act = r.json()["actions"][0]
    assert act["ok"], r.json()
    after = {x["title"] for x in stops(db, 2)}
    assert "金沙遗址博物馆" in after
    assert act["dropped"], "排不下时要腾位置"
    assert "去掉了" in r.json()["reply"] and set(act["dropped"]) == before - after
    assert "晚餐" in meals(db, 2)


def test_add_named_restaurant_becomes_a_meal(env):
    client, db, state = env
    state["provider"] = FakeNearby(
        [], named={"陈麻婆豆腐": [rpoi("cmp", lat=30.67, lng=104.05, name="陈麻婆豆腐(青华路店)")]}
    )
    state["llm"] = FakeLLM(
        {
            "reply": "晚饭去陈麻婆。",
            "actions": [{"op": "add_named", "day": 1, "name": "陈麻婆豆腐", "meal": "dinner"}],
        }
    )
    r = say(client, "第一天晚饭去陈麻婆豆腐", day_index=1)
    assert r.json()["actions"][0]["ok"], r.json()
    dinner = next(x for x in editable(db, 1) if x["title"].startswith("晚餐"))
    assert dinner["title"] == "晚餐 · 陈麻婆豆腐(青华路店)" and dinner["poi_id"] == "cmp"


def test_named_place_not_found_is_reported(env):
    client, _, state = env
    state["llm"] = FakeLLM(
        {"reply": "好", "actions": [{"op": "add_named", "day": 1, "name": "不存在的地方"}]}
    )
    r = say(client, "加上不存在的地方", day_index=1)
    assert r.json()["actions"][0]["ok"] is False and "没找到" in r.json()["reply"]


# ---- 计划 → 执行 → 检查 ---------------------------------------------------------------


def test_failed_action_gets_one_retry_with_the_results(env):
    client, db, state = env
    state["llm"] = llm = FakeLLM(
        # 第 1 轮：附近没有能换的（FakeNearby 是空的）→ 失败
        {"reply": "给你换一个。", "actions": [{"op": "replace", "ref": ref_of(db, "文殊院")}]},
        # 第 2 轮：看到失败原因，改成删掉
        {"reply": "附近没有合适的，先删掉文殊院。", "actions": [{"op": "remove", "ref": "D1-3"}]},
    )
    r = say(client, "文殊院不想去", day_index=1)
    body = r.json()
    assert [a["ok"] for a in body["actions"]] == [False, True]
    assert body["reply"].startswith("附近没有合适的") and "没改成" not in body["reply"]
    assert all(x["title"] != "文殊院" for x in db["items"])
    retry = llm.payloads[1]
    assert retry["previous_attempt"][0]["ok"] is False  # 模型拿到了失败原因
    assert all(
        i["title"] != "文殊院" or i["ref"] == "D1-3" for d in retry["itinerary"] for i in d["items"]
    )


def test_no_retry_when_everything_worked(env):
    client, db, state = env
    state["llm"] = llm = FakeLLM(
        {"reply": "删掉了。", "actions": [{"op": "remove", "ref": ref_of(db, "文殊院")}]}
    )
    say(client, "文殊院不去了", day_index=1)
    assert len(llm.payloads) == 1  # 全部成功不多调一次模型


# ---- 2：改完以后饭点有具体餐厅 ----------------------------------------------------------


def test_placeholder_meals_get_a_restaurant_after_an_edit(env):
    client, db, state = env
    state["provider"] = FakeNearby(
        [rpoi("r1", name="蜀大侠火锅", rating=4.7), rpoi("r2", name="钟水饺", rating=4.6)]
    )
    state["llm"] = FakeLLM(
        {"reply": "删掉了。", "actions": [{"op": "remove", "ref": ref_of(db, "文殊院")}]}
    )
    r = say(client, "文殊院不去了", day_index=1)
    titles = [x["title"] for x in editable(db, 1) if x["kind"] == "meal"]
    assert all(" · " in t for t in titles), titles  # 午餐、晚餐都有具体地点
    filled = {x["id"] for x in editable(db, 1) if x["kind"] == "meal"}
    assert filled <= set(r.json()["affected_item_ids"])  # App 会刷新这两张卡
    assert {x["poi_id"] for x in editable(db, 1) if x["kind"] == "meal"} == {"r1", "r2"}  # 不重复


# ---- 3：整体往晚移 -------------------------------------------------------------------


def test_shift_all_moves_every_day_without_cards_and_keeps_dinner(env):
    client, db, state = env
    # 之前「每天一次 start_after」留下的卡（第 2 天那张是误插的）
    db["items"].append(
        {**row(db, "成都博物馆"), "id": "stale-card", "kind": "transit", "title": "抵达成都",
         "poi_id": None, "start_time": "10:00:00", "end_time": "10:00:00", "sort_order": -1}
    )  # fmt: skip
    state["llm"] = FakeLLM(
        {"reply": "整体往后推到 11 点。", "actions": [{"op": "shift_all", "start_time": "11:00"}]}
    )
    r = say(client, "全部行程往晚移", day_index=1)
    assert r.json()["actions"][0]["ok"], r.json()
    assert cards(db) == []  # 没有新卡，误插的也清掉了
    for day in (1, 2, 3):
        first = editable(db, day)[0]
        assert first["start_time"][:5] >= "11:00"
        assert "晚餐" in meals(db, day)
    assert db["runs"][RUN_ID]["node_timings"]["day_window"] == {"start": "11:00"}


def test_shift_all_sticks_for_later_edits(env):
    client, db, state = env
    state["llm"] = FakeLLM(
        {"reply": "好", "actions": [{"op": "shift_all", "start_time": "11:00"}]},
        {"reply": "好", "actions": [{"op": "remove", "ref": "D2-1"}]},
    )
    say(client, "每天都晚点出门", day_index=2)
    say(client, "第二天第一站不去了", day_index=2)
    assert all(x["start_time"][:5] >= "11:00" for x in editable(db, 2))  # 不会排回 9 点


def test_middle_day_late_start_has_no_card(env):
    client, db, state = env
    state["llm"] = FakeLLM(
        {"reply": "好", "actions": [{"op": "start_after", "day": 2, "start_time": "14:00"}]},
        {"reply": "好", "actions": []},
    )
    say(client, "第二天上午有事", day_index=2)
    assert cards(db) == []
    assert all(x["start_time"][:5] >= "14:00" for x in editable(db, 2))
    assert db["runs"][RUN_ID]["node_timings"]["day_windows"] == {"2": {"start": "14:00"}}
    say(client, "第二天现在几点开始", day_index=2)
    assert state["llm"].payloads[1]["itinerary"][1]["starts_after"] == "14:00"


def test_generation_time_late_start_is_kept_by_replan(env):
    """生成时「想睡懒觉」解析出的 10:00 存在 node_timings.intent 里，之后改行程也照用。"""
    client, db, state = env
    db["runs"][RUN_ID]["node_timings"]["intent"] = {"daily_start": "10:30"}
    state["llm"] = FakeLLM({"reply": "好", "actions": [{"op": "remove", "ref": "D3-1"}]})
    say(client, "人民公园不去了", day_index=3)
    assert all(x["start_time"][:5] >= "10:30" for x in editable(db, 3))


def test_lost_meal_is_reported():
    from app.api.chat import _lost_meals

    before = [
        {"id": "m1", "day_index": 2, "kind": "meal", "title": "晚餐 · 小龙坎", "sort_order": 5},
        {"id": "m2", "day_index": 2, "kind": "meal", "title": "午餐", "sort_order": 2},
    ]
    assert _lost_meals(before, [], {2}, removed={"m2"}) == ["第 2 天的晚餐"]


def test_add_lunch_on_afternoon_arrival_day_makes_room(env):
    """12-01 真机反馈：第一天中午落地，「day1 加午饭」回「排不下午餐」。现在午饭排在落地后，时间不够就去掉一站。"""
    import uuid
    from dataclasses import replace
    from datetime import date

    from app.graph.models import load_fixture
    from app.graph.persist import plan_to_item_rows
    from app.graph.pipeline import chengdu_demo_ctx, plan_itinerary

    client, db, state = env
    pois, _ = load_fixture("chengdu")
    ctx = replace(chengdu_demo_ctx(date(2026, 10, 6)), arrive_at="13:00")
    day1 = [r for r in plan_to_item_rows(plan_itinerary(ctx, pois), ITIN_ID) if r["day_index"] == 1]
    for r in day1:
        r.update(id=str(uuid.uuid4()), locked=False)
    db["items"] = [r for r in db["items"] if r["day_index"] != 1] + day1
    assert not any(r["title"].startswith("午餐") for r in day1)  # 生成时就没有午饭

    state["provider"] = FakeNearby([rpoi("lunch", name="陈麻婆豆腐", rating=4.8)])
    state["llm"] = FakeLLM(
        {"reply": "帮你在落地后先安排午饭。", "actions": [{"op": "add", "day": 1, "meal": "lunch"}]}
    )
    r = say(client, "第一天到了想先吃饭", day_index=1)

    assert r.status_code == 200, r.json()
    body = r.json()
    assert body["actions"][0]["ok"] is True, body
    assert "陈麻婆豆腐" in body["reply"]
    rows = editable(db, 1)
    lunch = next(x for x in rows if x["title"].startswith("午餐"))
    assert lunch["title"] == "午餐 · 陈麻婆豆腐"
    assert "14:00" <= lunch["start_time"][:5] <= "14:30"  # 13:00 落地，14:00 开始玩，先吃饭
    assert all(x["start_time"][:5] >= "14:00" for x in rows)
    if body["actions"][0].get("dropped"):
        assert "去掉了" in body["reply"]


def test_english_failure_reply_says_why_in_english(env):
    """12-01 真机：英文界面里失败原因整个被省掉，或者混着中文。"""
    import re

    client, _, state = env
    state["provider"] = FakeNearby([])  # 附近没有餐厅
    state["llm"] = FakeLLM(
        {
            "reply": "Trying to add dinner on day 1.",
            "actions": [{"op": "add", "day": 1, "meal": "dinner"}],
        }
    )
    r = say(client, "add dinner on day 1", day_index=1, language="en")
    assert r.status_code == 200, r.json()
    reply = r.json()["reply"]
    assert reply == (
        "No changes were made. 1 change(s) could not be completed"
        " (Day 1: no suitable restaurant nearby)."
    )
    assert not re.search(r"[一-鿿]", reply)
