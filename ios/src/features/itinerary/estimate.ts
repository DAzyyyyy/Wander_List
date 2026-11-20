// 预算预览（Task 2.14）的数据整理：四段 breakdown + 人均 + 和用户预算的差。金额全程整数分。
// 数据来源：Agent 写进 itineraries.est_total_cents / est_breakdown（Task 2.10）。
// Agent 还没写时退回「部分估算」；只展示已知小计，不把缺失的城际交通/住宿冒充为 0。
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
  sourceLabel: string | null;
};

export type BudgetEstimate = {
  /** agent = 含 Agent 估算；partial = 只含客户端能确认的部分金额 */
  source: 'agent' | 'partial';
  totalCents: number | null; // 已知部分的小计；是否完整由 complete 明确标记
  perPersonCents: number | null;
  rows: BudgetRow[];
  /** 用户设的总预算；没设为 null */
  budgetCents: number | null;
  /** 估算 − 预算：正数 = 超了，负数 = 有富余；任一未知为 null */
  overBudgetCents: number | null;
  complete: boolean;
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
  trip: {
    party_size: number;
    budget_cents: number | null;
    intercity_transport_cents: number | null;
    intercity_transport_source: 'manual' | 'travelpayouts' | null;
    lodging_budget_cents: number | null;
    lodging_budget_source: 'manual' | null;
  },
): BudgetEstimate {
  const breakdown = itinerary.est_breakdown ?? {};
  const budgetCents = isCents(trip.budget_cents) ? trip.budget_cents : null;
  const localTransport = isCents(breakdown.local_transport)
    ? breakdown.local_transport
    : isCents(breakdown.transport) ? breakdown.transport : null;
  const intercity = isCents(trip.intercity_transport_cents) ? trip.intercity_transport_cents : null;
  const lodging = isCents(trip.lodging_budget_cents) ? trip.lodging_budget_cents : null;
  const tickets = isCents(breakdown.tickets)
    ? breakdown.tickets
    : ticketsSubtotalCents(items, trip.party_size);
  const food = isCents(breakdown.food) ? breakdown.food : null;
  const transport = localTransport !== null ? localTransport + (intercity ?? 0) : intercity;
  const amounts = [transport, lodging, tickets, food];
  const hasAgentEstimate = localTransport !== null || food !== null;
  const hasKnownAmount = amounts.some((amount) => amount !== null);
  const totalCents = hasKnownAmount
    ? amounts.reduce<number>((sum, amount) => sum + (amount ?? 0), 0)
    : null;
  const complete = amounts.every((amount) => amount !== null) && intercity !== null && lodging !== null;
  const sourceLabels: Record<BudgetKey, string | null> = {
    transport: intercity === null
      ? (localTransport === null ? null : '仅含市内交通估算 · 城际待填写')
      : trip.intercity_transport_source === 'travelpayouts'
        ? '市内估算 + Travelpayouts 缓存参考价'
        : '市内估算 + 手动输入',
    lodging: lodging === null ? null : '用户手动输入',
    tickets: tickets === null ? null : '系统估算',
    food: food === null ? null : '系统估算',
  };

  return {
    source: hasAgentEstimate ? 'agent' : 'partial',
    totalCents,
    perPersonCents: totalCents === null ? null : Math.floor(totalCents / trip.party_size),
    rows: BUDGET_SEGMENTS.map((s, i) => ({
      ...s,
      cents: amounts[i],
      share: (totalCents ?? 0) > 0 && amounts[i] !== null ? Math.min(1, (amounts[i] as number) / totalCents!) : 0,
      sourceLabel: sourceLabels[s.key],
    })),
    budgetCents,
    overBudgetCents: complete && budgetCents !== null && totalCents !== null ? totalCents - budgetCents : null,
    complete,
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
