import random
from typing import Literal

import httpx
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.auth import current_user
from app.errors import APIError
from app.supabase_client import get_supabase

router = APIRouter(tags=["Trips"])

_INVITE_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
_INVITE_CODE_MAX_ATTEMPTS = 5


def _generate_invite_code() -> str:
    return "".join(random.choices(_INVITE_CODE_ALPHABET, k=6))


class TripCreate(BaseModel):
    title: str
    market: str = Field(pattern="^(domestic|overseas)$")
    destination_city: str
    destination_country: str
    start_date: str
    end_date: str
    party_size: int = Field(gt=0)
    currency: str
    budget_cents: int | None = None
    lodging_pref: str | None = None
    inbound_arrival_time: str | None = Field(default=None, pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    outbound_departure_time: str | None = Field(default=None, pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")


class TripBaseUpdate(BaseModel):
    base_hotel_name: str | None = None
    base_lat: float | None = None
    base_lng: float | None = None


class TripTransportUpdate(BaseModel):
    transport_mode: Literal["flight", "train", "other"]
    departure_place: str = Field(min_length=1, max_length=100)
    arrival_place: str = Field(min_length=1, max_length=100)
    intercity_transport_cents: int = Field(ge=0)
    intercity_transport_source: Literal["manual", "travelpayouts"]


class TripLodgingBudgetUpdate(BaseModel):
    lodging_budget_cents: int = Field(gt=0)
    lodging_budget_source: Literal["manual"] = "manual"


class TripJoinRequest(BaseModel):
    invite_code: str


async def _require_member(supabase: httpx.AsyncClient, trip_id: str, user_id: str) -> None:
    resp = await supabase.get(
        "/trip_members",
        params={"trip_id": f"eq.{trip_id}", "user_id": f"eq.{user_id}", "select": "user_id"},
    )
    resp.raise_for_status()
    if not resp.json():
        raise APIError("NOT_TRIP_MEMBER", "不是该 trip 的成员", status_code=403)


@router.post("/trips", status_code=201)
async def create_trip(
    body: TripCreate,
    user_id: str = Depends(current_user),
    supabase: httpx.AsyncClient = Depends(get_supabase),
) -> dict:
    payload = body.model_dump(exclude_none=True)
    payload["owner_id"] = user_id

    trip = None
    for _ in range(_INVITE_CODE_MAX_ATTEMPTS):
        payload["invite_code"] = _generate_invite_code()
        resp = await supabase.post(
            "/trips", json=payload, headers={"Prefer": "return=representation"}
        )
        if resp.status_code == 409:
            continue  # invite_code 撞了，换一个重试
        resp.raise_for_status()
        trip = resp.json()[0]
        break
    if trip is None:
        raise APIError("INTERNAL_ERROR", "邀请码生成多次冲突，请重试", status_code=500, retriable=True)

    member_resp = await supabase.post(
        "/trip_members",
        json={"trip_id": trip["id"], "user_id": user_id, "role": "owner"},
    )
    if member_resp.status_code >= 400:
        # 补偿：owner 都加不进去，这个 trip 不完整，删掉避免留下孤儿数据
        await supabase.delete("/trips", params={"id": f"eq.{trip['id']}"})
        member_resp.raise_for_status()

    return {
        "trip": {"id": trip["id"], "invite_code": trip["invite_code"], "status": trip["status"]}
    }


async def _join_trip_by_code(
    invite_code: str,
    user_id: str,
    supabase: httpx.AsyncClient,
    expected_trip_id: str | None = None,
) -> dict:
    trip_resp = await supabase.get(
        "/trips",
        params={"invite_code": f"eq.{invite_code.upper()}", "select": "id,party_size"},
    )
    trip_resp.raise_for_status()
    trips = trip_resp.json()
    if not trips:
        raise APIError("INVALID_CODE", "邀请码不存在", status_code=404)
    trip = trips[0]
    if expected_trip_id is not None and trip["id"] != expected_trip_id:
        raise APIError("INVALID_CODE", "邀请码与行程不匹配", status_code=404)

    members_resp = await supabase.get(
        "/trip_members", params={"trip_id": f"eq.{trip['id']}", "select": "user_id"}
    )
    members_resp.raise_for_status()
    members = members_resp.json()
    if any(m["user_id"] == user_id for m in members):
        raise APIError("ALREADY_MEMBER", "已经是该 trip 的成员", status_code=409)
    if len(members) >= trip["party_size"]:
        raise APIError("TRIP_FULL", "trip 人数已满", status_code=409)

    join_resp = await supabase.post(
        "/trip_members", json={"trip_id": trip["id"], "user_id": user_id, "role": "member"}
    )
    join_resp.raise_for_status()

    return {"trip_id": trip["id"]}


@router.post("/trips/members/join")
async def join_trip_by_code(
    body: TripJoinRequest,
    user_id: str = Depends(current_user),
    supabase: httpx.AsyncClient = Depends(get_supabase),
) -> dict:
    return await _join_trip_by_code(body.invite_code, user_id, supabase)


@router.post("/trips/{trip_id}/members/join")
async def join_trip(
    trip_id: str,
    body: TripJoinRequest,
    user_id: str = Depends(current_user),
    supabase: httpx.AsyncClient = Depends(get_supabase),
) -> dict:
    return await _join_trip_by_code(body.invite_code, user_id, supabase, trip_id)


@router.get("/trips/{trip_id}/members")
async def list_trip_members(
    trip_id: str,
    user_id: str = Depends(current_user),
    supabase: httpx.AsyncClient = Depends(get_supabase),
) -> dict:
    await _require_member(supabase, trip_id, user_id)

    resp = await supabase.get(
        "/trip_members",
        params={
            "trip_id": f"eq.{trip_id}",
            "select": (
                "user_id,role,joined_at,"
                "profile:profiles!trip_members_user_id_fkey(display_name,avatar_url,payment_note)"
            ),
            "order": "joined_at.asc",
        },
    )
    resp.raise_for_status()
    return {"members": resp.json()}


@router.delete("/trips/{trip_id}/members/me", status_code=204)
async def leave_trip(
    trip_id: str,
    user_id: str = Depends(current_user),
    supabase: httpx.AsyncClient = Depends(get_supabase),
) -> None:
    membership_resp = await supabase.get(
        "/trip_members",
        params={
            "trip_id": f"eq.{trip_id}",
            "user_id": f"eq.{user_id}",
            "select": "role",
        },
    )
    membership_resp.raise_for_status()
    memberships = membership_resp.json()
    if not memberships:
        raise APIError("NOT_TRIP_MEMBER", "不是该 trip 的成员", status_code=403)
    if memberships[0]["role"] == "owner":
        raise APIError("OWNER_CANNOT_LEAVE", "行程创建者不能直接退出", status_code=409)

    expenses_resp = await supabase.get(
        "/expenses",
        params={"trip_id": f"eq.{trip_id}", "select": "id", "limit": "1"},
    )
    expenses_resp.raise_for_status()
    if expenses_resp.json():
        settlement_resp = await supabase.get(
            "/settlements",
            params={"trip_id": f"eq.{trip_id}", "scope": "eq.final", "select": "id", "limit": "1"},
        )
        settlement_resp.raise_for_status()
        if not settlement_resp.json():
            raise APIError("UNSETTLED_EXPENSES", "还有未结清账单，暂时不能退出", status_code=409)

    delete_resp = await supabase.delete(
        "/trip_members",
        params={"trip_id": f"eq.{trip_id}", "user_id": f"eq.{user_id}"},
    )
    delete_resp.raise_for_status()



@router.delete("/trips/{trip_id}", status_code=204)
async def delete_trip(
    trip_id: str,
    user_id: str = Depends(current_user),
    supabase: httpx.AsyncClient = Depends(get_supabase),
) -> None:
    """删除整个行程（仅创建者）。行程、行程项、成员、账单、结算等子表靠外键 ON DELETE CASCADE 一起删。"""
    resp = await supabase.get("/trips", params={"id": f"eq.{trip_id}", "select": "owner_id"})
    resp.raise_for_status()
    rows = resp.json()
    if not rows:
        raise APIError("NOT_FOUND", "trip 不存在", status_code=404)
    if rows[0]["owner_id"] != user_id:
        raise APIError("NOT_TRIP_OWNER", "只有行程创建者可以删除行程", status_code=403)

    delete_resp = await supabase.delete("/trips", params={"id": f"eq.{trip_id}"})
    delete_resp.raise_for_status()


@router.patch("/trips/{trip_id}/base")
async def update_trip_base(
    trip_id: str,
    body: TripBaseUpdate,
    user_id: str = Depends(current_user),
    supabase: httpx.AsyncClient = Depends(get_supabase),
) -> dict:
    await _require_member(supabase, trip_id, user_id)

    payload = body.model_dump(exclude_none=True)
    resp = await supabase.patch(
        "/trips",
        params={"id": f"eq.{trip_id}"},
        json=payload,
        headers={"Prefer": "return=representation"},
    )
    resp.raise_for_status()
    rows = resp.json()
    if not rows:
        raise APIError("NOT_FOUND", "trip 不存在", status_code=404)

    return {"trip": rows[0]}


@router.patch("/trips/{trip_id}/transport")
async def update_trip_transport(
    trip_id: str,
    body: TripTransportUpdate,
    user_id: str = Depends(current_user),
    supabase: httpx.AsyncClient = Depends(get_supabase),
) -> dict:
    """Save a user-confirmed intercity estimate; no unofficial 12306 API is called."""
    await _require_member(supabase, trip_id, user_id)

    resp = await supabase.patch(
        "/trips",
        params={"id": f"eq.{trip_id}"},
        json=body.model_dump(),
        headers={"Prefer": "return=representation"},
    )
    resp.raise_for_status()
    rows = resp.json()
    if not rows:
        raise APIError("NOT_FOUND", "trip 不存在", status_code=404)
    return {"trip": rows[0]}


@router.patch("/trips/{trip_id}/lodging-budget")
async def update_trip_lodging_budget(
    trip_id: str,
    body: TripLodgingBudgetUpdate,
    user_id: str = Depends(current_user),
    supabase: httpx.AsyncClient = Depends(get_supabase),
) -> dict:
    """Save the total lodging amount after the user verifies it on a booking site."""
    await _require_member(supabase, trip_id, user_id)
    resp = await supabase.patch(
        "/trips",
        params={"id": f"eq.{trip_id}"},
        json=body.model_dump(),
        headers={"Prefer": "return=representation"},
    )
    resp.raise_for_status()
    rows = resp.json()
    if not rows:
        raise APIError("NOT_FOUND", "trip 不存在", status_code=404)
    return {"trip": rows[0]}
