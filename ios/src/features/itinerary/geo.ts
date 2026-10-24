// 单日地图的坐标处理（Task 3.6）。纯函数，不依赖 RN。
// DB 里存的是 WGS-84（见 backend/providers/geo.py）。国内地图底图是 GCJ-02，直接画会偏几百米，
// 所以国内行程在画图前转成 GCJ-02；算法和 backend/providers/geo.py 的 wgs84_to_gcj02 一致。
import type { ItineraryItem, Market } from '@/core/models';

export type LatLng = { latitude: number; longitude: number };

const A = 6378245.0;
const EE = 0.00669342162296594323;

function outOfChina(lat: number, lng: number): boolean {
  return !(72.004 <= lng && lng <= 137.8347 && 0.8293 <= lat && lat <= 55.8271);
}

function transformLat(x: number, y: number): number {
  let ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(y * Math.PI) + 40.0 * Math.sin((y / 3.0) * Math.PI)) * 2.0) / 3.0;
  ret += ((160.0 * Math.sin((y / 12.0) * Math.PI) + 320 * Math.sin((y * Math.PI) / 30.0)) * 2.0) / 3.0;
  return ret;
}

function transformLng(x: number, y: number): number {
  let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(x * Math.PI) + 40.0 * Math.sin((x / 3.0) * Math.PI)) * 2.0) / 3.0;
  ret += ((150.0 * Math.sin((x / 12.0) * Math.PI) + 300.0 * Math.sin((x / 30.0) * Math.PI)) * 2.0) / 3.0;
  return ret;
}

export function wgs84ToGcj02(lat: number, lng: number): LatLng {
  if (outOfChina(lat, lng)) return { latitude: lat, longitude: lng };
  let dLat = transformLat(lng - 105.0, lat - 35.0);
  let dLng = transformLng(lng - 105.0, lat - 35.0);
  const radLat = (lat / 180.0) * Math.PI;
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((A * (1 - EE)) / (magic * sqrtMagic)) * Math.PI);
  dLng = (dLng * 180.0) / ((A / sqrtMagic) * Math.cos(radLat) * Math.PI);
  return { latitude: lat + dLat, longitude: lng + dLng };
}

/** 国内行程且开启转换时转 GCJ-02，否则原样。convert=false 用来在真机上对比有没有偏。 */
export function toMapCoord(lat: number, lng: number, market: Market | undefined, convert = true): LatLng {
  return market === 'domestic' && convert ? wgs84ToGcj02(lat, lng) : { latitude: lat, longitude: lng };
}

export type MapStop = {
  id: string;
  /** 当天第几站（只数有坐标的站，从 1 起），住宿起点不占序号 */
  order: number;
  title: string;
  startTime: string | null;
  coord: LatLng;
};

/** 当天有坐标的站点（交通段不画 marker），按 sort_order */
export function buildStops(
  items: ItineraryItem[],
  dayIndex: number,
  market: Market | undefined,
  convert = true,
): MapStop[] {
  return items
    .filter((i) => i.day_index === dayIndex && i.kind !== 'transit' && i.lat !== null && i.lng !== null)
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((i, idx) => ({
      id: i.id,
      order: idx + 1,
      title: i.title,
      startTime: i.start_time,
      coord: toMapCoord(i.lat as number, i.lng as number, market, convert),
    }));
}

/** 路线折线：住宿（有就作起点）→ 各站，相邻重复点去掉 */
export function routeCoords(base: LatLng | null, stops: MapStop[]): LatLng[] {
  const pts = [...(base ? [base] : []), ...stops.map((s) => s.coord)];
  return pts.filter((p, i) => i === 0 || p.latitude !== pts[i - 1].latitude || p.longitude !== pts[i - 1].longitude);
}
