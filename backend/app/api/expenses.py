from datetime import date
from typing import Literal

import httpx
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, model_validator

from app.auth import current_user
from app.errors import APIError
from app.supabase_client import get_supabase

router = APIRouter(tags=["Expenses"])

ExpenseCategory = Literal["food", "transport", "ticket", "lodging", "shopping", "other"]
ExpenseSource = Literal["manual", "itinerary"]


class ExpenseShareInput(BaseModel):
    user_id: str
    share_cents: int | None = Field(default=None, ge=0)


class ExpenseCreate(BaseModel):
    trip_id: str
    expense_date: date
    category: ExpenseCategory
    title: str = Field(min_length=1, max_length=120)
    amount_cents: int = Field(gt=0)
    currency: str = Field(min_length=3, max_length=3)
    payer_id: str
    shares: list[ExpenseShareInput] = Field(min_length=1)
    source: ExpenseSource = "manual"

    @model_validator(mode="after")
    def validate_shares(self):
        user_ids = [share.user_id for share in self.shares]
        if len(user_ids) != len(set(user_ids)):
            raise ValueError("分摊人不能重复")
        explicit = [share.share_cents is not None for share in self.shares]
        if any(explicit) and not all(explicit):
            raise ValueError("share_cents 必须全部填写或全部省略")
        explicit_total = sum(share.share_cents or 0 for share in self.shares)
        if all(explicit) and explicit_total != self.amount_cents:
            raise ValueError("分摊金额合计必须等于支出金额")
        return self


def split_evenly(amount_cents: int, user_ids: list[str]) -> list[dict]:
    """按 user_id 字典序稳定分余数，保证每次重算结果一致。"""
    ordered = sorted(user_ids)
    base, remainder = divmod(amount_cents, len(ordered))
    return [
        {"user_id": user_id, "share_cents": base + (1 if index < remainder else 0)}
        for index, user_id in enumerate(ordered)
    ]


@router.post("/expenses", status_code=201)
async def create_expense(
    body: ExpenseCreate,
    user_id: str = Depends(current_user),
    supabase: httpx.AsyncClient = Depends(get_supabase),
) -> dict:
    members_resp = await supabase.get(
        "/trip_members",
        params={"trip_id": f"eq.{body.trip_id}", "select": "user_id"},
    )
    members_resp.raise_for_status()
    member_ids = {row["user_id"] for row in members_resp.json()}
    if user_id not in member_ids:
        raise APIError("NOT_TRIP_MEMBER", "不是该 trip 的成员", status_code=403)
    if body.payer_id not in member_ids:
        raise APIError("INVALID_EXPENSE", "付款人不是该 trip 成员", status_code=422)

    share_user_ids = [share.user_id for share in body.shares]
    if not set(share_user_ids).issubset(member_ids):
        raise APIError("INVALID_EXPENSE", "分摊人包含非 trip 成员", status_code=422)

    shares = (
        [{"user_id": share.user_id, "share_cents": share.share_cents} for share in body.shares]
        if body.shares[0].share_cents is not None
        else split_evenly(body.amount_cents, share_user_ids)
    )
    expense_resp = await supabase.post(
        "/expenses",
        json=body.model_dump(mode="json", exclude={"shares"}),
        headers={"Prefer": "return=representation"},
    )
    expense_resp.raise_for_status()
    expense = expense_resp.json()[0]

    share_resp = await supabase.post(
        "/expense_shares",
        json=[{**share, "expense_id": expense["id"]} for share in shares],
        headers={"Prefer": "return=representation"},
    )
    if share_resp.status_code >= 400:
        await supabase.delete("/expenses", params={"id": f"eq.{expense['id']}"})
        share_resp.raise_for_status()

    return {"expense": {**expense, "shares": shares}}
