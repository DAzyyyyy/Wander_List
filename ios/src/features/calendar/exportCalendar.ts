// 导出到系统日历（Task 3.7）：每个 trip 建一个独立日历，可一键删除。
// expo-calendar 在 Expo Go 里不存在，所以只在点击导出时才动态 import，
// 没有的话抛 UNAVAILABLE，由界面提示「需要 development build」，不影响 Expo Go 里的其他功能。
// 需要全量日历权限：写入专用权限不能创建 / 删除日历（官方文档）。
import { Platform } from 'react-native';
import type { ItineraryItem } from '@/core/models';
import { currentLanguage } from '@/core/i18n/runtime';
import { translateText } from '@/core/i18n/translate';
import { cacheStorage } from '../itinerary/cacheStorage';
import { buildCalendarEvents, calendarTitle, type CalendarTrip } from './buildEvents';

type CalendarLib = typeof import('expo-calendar');

export type CalendarErrorCode = 'UNAVAILABLE' | 'PERMISSION_DENIED' | 'NO_SOURCE' | 'NO_EVENTS';

export class CalendarError extends Error {
  constructor(
    readonly code: CalendarErrorCode,
    readonly canAskAgain = false,
  ) {
    super(code);
    this.name = 'CalendarError';
  }
}

export type ExportResult = { calendarTitle: string; created: number; failed: number };

const COLOR = '#4F6BFF';
const mappingKey = (tripId: string) => `calendar-export:${tripId}`;

async function loadLib(): Promise<CalendarLib> {
  try {
    return await import('expo-calendar');
  } catch {
    throw new CalendarError('UNAVAILABLE');
  }
}

async function ensurePermission(Calendar: CalendarLib): Promise<void> {
  let res;
  try {
    res = await Calendar.requestCalendarPermissions(); // 全量权限
  } catch {
    // Expo Go 里 import 能成功但调用原生方法会抛
    throw new CalendarError('UNAVAILABLE');
  }
  if (!res.granted) throw new CalendarError('PERMISSION_DENIED', res.canAskAgain);
}

function pickSource(Calendar: CalendarLib, existing: { source: unknown }[]) {
  if (Platform.OS === 'ios') {
    const sources = Calendar.getSourcesSync();
    // 优先本地账户（官方示例的做法）；没有再退回第一个
    return sources.find((s) => s.type === Calendar.SourceType.LOCAL) ?? sources[0] ?? null;
  }
  // 安卓没有 sources 接口，沿用已有日历的 source
  return (existing[0]?.source as ReturnType<CalendarLib['getSourcesSync']>[number] | undefined) ?? null;
}

async function readMappedCalendarId(tripId: string): Promise<string | null> {
  try {
    const raw = await cacheStorage.getItem(mappingKey(tripId));
    return raw ? (JSON.parse(raw).calendarId as string) : null;
  } catch {
    return null;
  }
}

async function deleteMappedCalendar(Calendar: CalendarLib, tripId: string): Promise<boolean> {
  const id = await readMappedCalendarId(tripId);
  if (!id) return false;
  const calendars = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
  const target = calendars.find((c) => c.id === id);
  await target?.delete();
  await cacheStorage.removeItem(mappingKey(tripId));
  return !!target;
}

/** 导出：先删掉上次导出的日历再重建，所以重复导出不会越积越多 */
export async function exportTripToCalendar(tripId: string, trip: CalendarTrip, items: ItineraryItem[]): Promise<ExportResult> {
  const language = currentLanguage();
  const specs = buildCalendarEvents(trip, items, Platform.OS === 'ios' ? 'ios' : 'other', language);
  if (specs.length === 0) throw new CalendarError('NO_EVENTS');

  const Calendar = await loadLib();
  await ensurePermission(Calendar);

  await deleteMappedCalendar(Calendar, tripId).catch((e) => console.warn('delete old calendar failed', e));

  const existing = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
  const source = pickSource(Calendar, existing);
  if (!source) throw new CalendarError('NO_SOURCE');

  const title = calendarTitle(translateText(trip.title, language));
  const calendar = await Calendar.createCalendar({
    title,
    color: COLOR,
    entityType: Calendar.EntityTypes.EVENT,
    source,
  });
  await cacheStorage.setItem(mappingKey(tripId), JSON.stringify({ calendarId: calendar.id, createdAt: new Date().toISOString() }));

  let created = 0;
  let failed = 0;
  for (const s of specs) {
    try {
      await calendar.createEvent({
        title: s.title,
        startDate: s.startDate,
        endDate: s.endDate,
        ...(s.timeZone ? { timeZone: s.timeZone } : {}),
        location: s.location,
        notes: s.notes,
        ...(s.url ? { url: s.url } : {}),
        alarms: s.alarms,
      });
      created += 1;
    } catch (e) {
      failed += 1;
      console.warn('createEvent failed', s.itemId, e);
    }
  }
  return { calendarTitle: title, created, failed };
}

/** 一键删除这个 trip 导出的日历；返回 false = 没有可删的 */
export async function deleteTripCalendar(tripId: string): Promise<boolean> {
  if (!(await readMappedCalendarId(tripId))) return false;
  const Calendar = await loadLib();
  await ensurePermission(Calendar);
  return deleteMappedCalendar(Calendar, tripId);
}
