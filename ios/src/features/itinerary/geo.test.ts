import { describe, expect, it } from 'vitest';
import type { ItineraryItem } from '@/core/models';
import { buildStops, routeCoords, toMapCoord, wgs84ToGcj02 } from './geo';

function item(id: string, sort: number, extra: Partial<ItineraryItem> = {}): ItineraryItem {
  return { id, day_index: 1, sort_order: sort, kind: 'poi', title: id, start_time: '09:00:00', lat: 30.65, lng: 104.06, ...extra } as ItineraryItem;
}

describe('wgs84ToGcj02', () => {
  // 期望值来自 backend/providers/geo.py 的 wgs84_to_gcj02，两端算法必须一致
  it('和后端实现一致（北京）', () => {
    const p = wgs84ToGcj02(39.9087, 116.3975);
    expect(p.latitude).toBeCloseTo(39.91010349934476, 6);
    expect(p.longitude).toBeCloseTo(116.40374357265176, 6);
  });
  it('和后端实现一致（成都）', () => {
    const p = wgs84ToGcj02(30.6586, 104.0647);
    expect(p.latitude).toBeCloseTo(30.656177285002208, 6);
    expect(p.longitude).toBeCloseTo(104.06720545761553, 6);
  });
  it('境外坐标原样返回', () => {
    expect(wgs84ToGcj02(35.6762, 139.6503)).toEqual({ latitude: 35.6762, longitude: 139.6503 });
  });
});

describe('toMapCoord', () => {
  it('只对国内行程转换，且可以关掉', () => {
    expect(toMapCoord(30.6586, 104.0647, 'domestic').latitude).not.toBe(30.6586);
    expect(toMapCoord(30.6586, 104.0647, 'domestic', false).latitude).toBe(30.6586);
    expect(toMapCoord(30.6586, 104.0647, 'overseas').latitude).toBe(30.6586);
    expect(toMapCoord(30.6586, 104.0647, undefined).latitude).toBe(30.6586);
  });
});

describe('buildStops', () => {
  it('只取当天、有坐标、非交通段，按 sort_order 编号', () => {
    const items = [
      item('c', 2),
      item('a', 0),
      item('t', 1, { kind: 'transit' }),
      item('n', 3, { lat: null, lng: null }),
      item('x', 0, { day_index: 2 }),
    ];
    const stops = buildStops(items, 1, 'overseas');
    expect(stops.map((s) => [s.id, s.order])).toEqual([
      ['a', 1],
      ['c', 2],
    ]);
  });
});

describe('routeCoords', () => {
  const stop = (lat: number, lng: number, id = 's') => ({ id, order: 1, title: id, startTime: null, coord: { latitude: lat, longitude: lng } });
  it('住宿作起点', () => {
    const r = routeCoords({ latitude: 1, longitude: 1 }, [stop(2, 2), stop(3, 3)]);
    expect(r).toHaveLength(3);
    expect(r[0]).toEqual({ latitude: 1, longitude: 1 });
  });
  it('没有住宿就从第一站开始，相邻重复点去掉', () => {
    const r = routeCoords(null, [stop(2, 2), stop(2, 2), stop(3, 3)]);
    expect(r).toHaveLength(2);
  });
});
