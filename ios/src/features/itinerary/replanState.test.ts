import { describe, expect, it } from 'vitest';
import type { ItineraryItem } from '@/core/models';
import { idsToRefetch, mergeReplan } from './replanState';

function item(id: string, sort: number, extra: Partial<ItineraryItem> = {}): ItineraryItem {
  return { id, day_index: 1, sort_order: sort, kind: 'poi', title: id, start_time: '09:00:00', ...extra } as ItineraryItem;
}

const base = [item('a', 0), item('b', 1), item('c', 2), item('d', 0, { day_index: 2 })];

describe('idsToRefetch', () => {
  it('合并并去重', () => {
    expect(idsToRefetch(['a', 'b'], 'b')).toEqual(['a', 'b']);
    expect(idsToRefetch(['a'], 'n')).toEqual(['a', 'n']);
    expect(idsToRefetch(['a'], null)).toEqual(['a']);
  });
});

describe('mergeReplan', () => {
  it('replace：新 item 顶替目标，后续 item 用新时间覆盖，其他天不动', () => {
    const out = mergeReplan({
      items: base,
      targetId: 'b',
      action: 'replace',
      newItemId: 'n',
      affectedIds: ['b', 'n', 'c'],
      fetched: [item('n', 1), item('c', 2, { start_time: '11:00:00' })],
    });
    expect(out.map((i) => i.id)).toEqual(['a', 'n', 'c', 'd']);
    expect(out.find((i) => i.id === 'c')?.start_time).toBe('11:00:00');
  });

  it('remove：目标被删，后续 item 时间前移', () => {
    const out = mergeReplan({
      items: base,
      targetId: 'b',
      action: 'remove',
      newItemId: null,
      affectedIds: ['b', 'c'],
      fetched: [item('c', 2, { start_time: '08:00:00' })],
    });
    expect(out.map((i) => i.id)).toEqual(['a', 'c', 'd']);
  });

  it('remove：即使 affected 里没列目标，目标也要删', () => {
    const out = mergeReplan({ items: base, targetId: 'b', action: 'remove', newItemId: null, affectedIds: ['c'], fetched: [item('c', 2)] });
    expect(out.map((i) => i.id)).toEqual(['a', 'c', 'd']);
  });

  it('replace：新 item 与目标同 id（原地更新）时不删目标', () => {
    const out = mergeReplan({
      items: base,
      targetId: 'b',
      action: 'replace',
      newItemId: 'b',
      affectedIds: ['b'],
      fetched: [item('b', 1, { title: '新标题' })],
    });
    expect(out.find((i) => i.id === 'b')?.title).toBe('新标题');
    expect(out).toHaveLength(4);
  });

  it('free 空档：服务端新建的 item 会出现在列表里并按 sort_order 排好', () => {
    const out = mergeReplan({
      items: base,
      targetId: 'b',
      action: 'remove',
      newItemId: null,
      affectedIds: ['b', 'f'],
      fetched: [item('f', 1, { kind: 'free' })],
    });
    expect(out.map((i) => i.id)).toEqual(['a', 'f', 'c', 'd']);
  });

  it('shift_time：原地更新，目标不删，后续 item 时间覆盖', () => {
    const out = mergeReplan({
      items: base,
      targetId: 'b',
      action: 'shift_time',
      newItemId: null,
      affectedIds: ['b', 'c'],
      fetched: [item('b', 1, { start_time: '10:30:00' }), item('c', 2, { start_time: '12:00:00' })],
    });
    expect(out.map((i) => i.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(out.find((i) => i.id === 'b')?.start_time).toBe('10:30:00');
  });

  it('删掉用餐行：affected 里有但读不到的 id 一并删除', () => {
    const out = mergeReplan({
      items: base,
      targetId: 'b',
      action: 'remove',
      newItemId: null,
      affectedIds: ['b', 'c'],
      fetched: [],
    });
    expect(out.map((i) => i.id)).toEqual(['a', 'd']);
  });
});
