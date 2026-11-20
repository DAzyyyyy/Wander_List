import { describe, expect, it } from 'vitest';
import type { ItineraryItem } from '@/core/models';
import { buildEstimate, formatCentsAsYuan, itinerarySummary, ticketsSubtotalCents } from './estimate';

function item(partial: Partial<ItineraryItem>): ItineraryItem {
  return {
    id: 'id',
    itinerary_id: 'itin',
    day_index: 1,
    sort_order: 0,
    kind: 'poi',
    title: '景点',
    poi_id: null,
    lat: null,
    lng: null,
    start_time: null,
    end_time: null,
    duration_min: null,
    needs_reservation: false,
    needs_ticket: false,
    opening_hours: null,
    ticket_price_cents: null,
    est_cost_cents: null,
    rating: null,
    booking_url: null,
    notes: null,
    locked: false,
    created_at: '',
    updated_at: '',
    ...partial,
  };
}

const trip = {
  party_size: 3,
  budget_cents: 600_000,
  intercity_transport_cents: 40_000,
  intercity_transport_source: 'manual' as const,
  lodging_budget_cents: 220_000,
  lodging_budget_source: 'manual' as const,
};

describe('buildEstimate：Agent 给了估算', () => {
  // api.md 里 estimate 接口的示例数据
  const itinerary = {
    est_total_cents: 542_000,
    est_breakdown: { local_transport: 140_000, tickets: 52_000, food: 90_000 },
  };

  it('四段 + 总额 + 人均（向下取整）', () => {
    const e = buildEstimate(itinerary, [], trip);
    expect(e.source).toBe('agent');
    expect(e.totalCents).toBe(542_000);
    expect(e.perPersonCents).toBe(180_666);
    expect(e.rows.map((r) => r.cents)).toEqual([180_000, 220_000, 52_000, 90_000]);
  });

  it('各段占比加起来约等于 1', () => {
    const e = buildEstimate(itinerary, [], trip);
    expect(e.rows.reduce((s, r) => s + r.share, 0)).toBeCloseTo(1, 5);
  });

  it('和预算比：有富余是负数，超了是正数，没设预算是 null', () => {
    expect(buildEstimate(itinerary, [], trip).overBudgetCents).toBe(-58_000);
    expect(buildEstimate(itinerary, [], { ...trip, budget_cents: 500_000 }).overBudgetCents).toBe(42_000);
    expect(buildEstimate(itinerary, [], { ...trip, budget_cents: null }).overBudgetCents).toBeNull();
  });

  it('没给总额时用四段之和；缺的段显示待估算', () => {
    const e = buildEstimate(
      { est_total_cents: null, est_breakdown: { tickets: 30_000, food: 60_000 } },
      [],
      { ...trip, intercity_transport_cents: null, intercity_transport_source: null, lodging_budget_cents: null, lodging_budget_source: null },
    );
    expect(e.totalCents).toBe(90_000);
    expect(e.rows.find((r) => r.key === 'transport')?.cents).toBeNull();
  });
});

describe('buildEstimate：Agent 还没给估算', () => {
  const items = [
    item({ ticket_price_cents: 5000 }),
    item({ ticket_price_cents: 0 }),
    item({ kind: 'meal', title: '午餐' }),
  ];

  it('只算门票 × 人数，明确显示为不完整的已知小计', () => {
    const e = buildEstimate(
      { est_total_cents: null, est_breakdown: null },
      items,
      { ...trip, intercity_transport_cents: null, intercity_transport_source: null, lodging_budget_cents: null, lodging_budget_source: null },
    );
    expect(e.source).toBe('partial');
    expect(e.totalCents).toBe(15_000);
    expect(e.perPersonCents).toBe(5_000);
    expect(e.overBudgetCents).toBeNull();
    expect(e.rows.find((r) => r.key === 'tickets')?.cents).toBe(15_000);
    expect(e.rows.filter((r) => r.cents === null).map((r) => r.key)).toEqual(['transport', 'lodging', 'food']);
    expect(e.budgetCents).toBe(600_000);
  });

  it('空的 est_breakdown 对象也算没给', () => {
    expect(buildEstimate({ est_total_cents: null, est_breakdown: {} }, items, trip).source).toBe('partial');
  });
});

describe('ticketsSubtotalCents', () => {
  it('没有任何票价信息 → null（未知，不是 0）', () => {
    expect(ticketsSubtotalCents([item({}), item({ kind: 'meal' })], 3)).toBeNull();
  });

  it('全是免费景点 → 0', () => {
    expect(ticketsSubtotalCents([item({ ticket_price_cents: 0 })], 3)).toBe(0);
  });
});

describe('展示', () => {
  it('分 → 整数元，千分位', () => {
    expect(formatCentsAsYuan(542_000)).toBe('¥5,420');
    expect(formatCentsAsYuan(180_666)).toBe('¥1,807');
    expect(formatCentsAsYuan(0)).toBe('¥0');
  });

  it('行程概览', () => {
    const s = itinerarySummary([
      item({ day_index: 1, needs_ticket: true }),
      item({ day_index: 1, kind: 'meal' }),
      item({ day_index: 2, needs_reservation: true }),
      item({ day_index: 3 }),
    ]);
    expect(s).toEqual({ days: 3, pois: 3, needTicket: 1, needReservation: 1 });
  });
});
