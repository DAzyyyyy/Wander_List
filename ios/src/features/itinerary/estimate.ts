// 预算预览（Task 2.14）的数据整理：四段 breakdown + 人均 + 和用户预算的差。金额全程整数分。
// 数据来源：Agent 写进 itineraries.est_total_cents / est_breakdown（Task 2.10）。
// Agent 还没写时退回「部分估算」：只有门票能从 itinerary_items.ticket_price_cents × 人数算出来，其余待估算。
import type { Itinerary, ItineraryItem } from '@/core/models';

export type BudgetKey = 'transport' | 'lodging' | 'tickets' | 'food';

export const BUDGET_SEGMENTS: { key: BudgetKey; label: string; emoji: string }[] = [
  { key: 'transport', label: '交通', emoji: '🚄' },
  { key: 'lodging', label: '住宿', emoji: '🏨' },
  { key: 'tickets', label: '门票', emoji: '🎫' },
  { key: 'food', label: '餐饮', emoji: '🍜' },
];

export type BudgetRow = {
  key: BudgetKey;
  label: string;
  emoji: string;
  cents: number | null; // null = 待估算
  share: number; // 占总额的比例 0–1，画条用；总额未知时为 0
};

export type BudgetEstimate = {
  /** agent = Agent 给的完整估算；partial = 只算得出门票 */
  source: 'agent' | 'partial';
  totalCents: number | null; // partial 时为 null（不拿一段冒充总额）
  perPersonCents: number | null;
  rows: BudgetRow[];
  /** 用户设的总预算；没设为 null */
  budgetCents: number | null;
  /** 估算 − 预算：正数 = 超了，负数 = 有富余；任一未知为 null */
  overBudgetCents: number | null;
};

function isCents(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

/** 门票小计：每个 item 的票价 × 人数。一个带票价的 item 都没有时返回 null（未知，不是 0） */
export function ticketsSubtotalCents(items: ItineraryItem[], partySize: number): number | null {
  const priced = items.filter((it) => isCents(it.ticket_price_cents));
  if (priced.length === 0) return null;
  return priced.reduce((sum, it) => sum + (it.ticket_price_cents as number), 0) * partySize;
}

export function buildEstimate(
  itinerary: Pick<Itinerary, 'est_total_cents' | 'est_breakdown'>,
  items: ItineraryItem[],
  trip: { party_size: number; budget_cents: number | null },
): BudgetEstimate {
  const breakdown = itinerary.est_breakdown ?? {};
  const hasAgentEstimate = BUDGET_SEGMENTS.some((s) => isCents(breakdown[s.key]));
  const budgetCents = isCents(trip.budget_cents) ? trip.budget_cents : null;

  if (!hasAgentEstimate) {
    const tickets = ticketsSubtotalCents(items, trip.party_size);
    return {
      source: 'partial',
      totalCents: null,
      perPersonCents: null,
      rows: BUDGET_SEGMENTS.map((s) => ({ ...s, cents: s.key === 'tickets' ? tickets : null, share: 0 })),
      budgetCents,
      overBudgetCents: null,
    };
  }

  const amounts = BUDGET_SEGMENTS.map((s) => (isCents(breakdown[s.key]) ? (breakdown[s.key] as number) : null));
  const sum = amounts.reduce<number>((acc, v) => acc + (v ?? 0), 0);
  // 以 Agent 给的总额为准；没给就用四段之和
  const totalCents = isCents(itinerary.est_total_cents) ? itinerary.est_total_cents : sum;

  return {
    source: 'agent',
    totalCents,
    perPersonCents: Math.floor(totalCents / trip.party_size),
    rows: BUDGET_SEGMENTS.map((s, i) => ({
      ...s,
      cents: amounts[i],
      share: totalCents > 0 && amounts[i] !== null ? Math.min(1, (amounts[i] as number) / totalCents) : 0,
    })),
    budgetCents,
    overBudgetCents: budgetCents !== null ? totalCents - budgetCents : null,
  };
}

/** 整数分 → "¥5,420"（预算预览只看整数元，四舍五入） */
export function formatCentsAsYuan(cents: number): string {
  return `¥${Math.round(cents / 100).toLocaleString('en-US')}`;
}

/** 行程概览：几天、几个景点、几个要提前购票 / 预定 */
export function itinerarySummary(items: ItineraryItem[]): {
  days: number;
  pois: number;
  needTicket: number;
  needReservation: number;
} {
  const pois = items.filter((it) => it.kind === 'poi');
  return {
    days: new Set(items.map((it) => it.day_index)).size,
    pois: pois.length,
    needTicket: items.filter((it) => it.needs_ticket).length,
    needReservation: items.filter((it) => it.needs_reservation).length,
  };
}
