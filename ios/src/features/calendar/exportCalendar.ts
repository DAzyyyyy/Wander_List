// 导出到系统日历（Task 3.7）：每个 trip 建一个独立日历，可一键删除。
// expo-calendar 在 Expo Go 里不存在，所以只在点击导出时才动态 import，
// 没有的话抛 UNAVAILABLE，由界面提示「需要 development build」，不影响 Expo Go 里的其他功能。
// 需要全量日历权限：写入专用权限不能创建 / 删除日历（官方文档）。
import { Platform } from 'react-native';
import type { ItineraryItem } from '@/core/models';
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

// TODO(调试用，查完闪退删掉)：原生崩溃 try/catch 抓不到，也没有日志可看。
// 每一步之前先把步骤名写进本地存储；App 被崩溃杀掉后，下次打开「导出日历」菜单就能读到停在哪一步。
const TRACE_KEY = 'calendar-trace';
async function trace(step: string): Promise<void> {
  console.log('[calendar]', step);
  await cacheStorage.setItem(TRACE_KEY, step).catch(() => {});
}
/** 上次导出没走完（崩溃）时返回停下的步骤，并清掉记录；正常结束返回 null */
export async function takeCrashedCalendarStep(): Promise<string | null> {
  try {
    const step = await cacheStorage.getItem(TRACE_KEY);
    await cacheStorage.removeItem(TRACE_KEY);
    return step && step !== 'done' ? step : null;
  } catch {
    return null;
  }
}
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
  const specs = buildCalendarEvents(trip, items);
  if (specs.length === 0) throw new CalendarError('NO_EVENTS');

  await trace('1 加载日历库');
  const Calendar = await loadLib();
  await trace('2 请求日历权限');
  await ensurePermission(Calendar);

  await trace('3 删除上次导出的日历');
  await deleteMappedCalendar(Calendar, tripId).catch((e) => console.warn('delete old calendar failed', e));

  await trace('4 读取已有日历和账户');
  const existing = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
  const source = pickSource(Calendar, existing);
  if (!source) throw new CalendarError('NO_SOURCE');

  const title = calendarTitle(trip.title);
  await trace('5 创建日历');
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
    await trace(`6 创建第 ${created + failed + 1}/${specs.length} 个事件（${s.title}）`);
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
  await trace('done');
  return { calendarTitle: title, created, failed };
}

/** 一键删除这个 trip 导出的日历；返回 false = 没有可删的 */
export async function deleteTripCalendar(tripId: string): Promise<boolean> {
  if (!(await readMappedCalendarId(tripId))) return false;
  const Calendar = await loadLib();
  await ensurePermission(Calendar);
  return deleteMappedCalendar(Calendar, tripId);
}
