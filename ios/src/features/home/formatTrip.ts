import type { Trip } from '@/core/models';

const STATUS_LABEL: Record<Trip['status'], string> = {
  draft: '草稿',
  planned: '已规划',
  ongoing: '进行中',
  settled: '已结算',
  archived: '已归档',
};

export function tripStatusLabel(status: Trip['status']): string {
  return STATUS_LABEL[status];
}

/** "2026-10-01" → "10月1日"；不走 new Date，避免时区把日期挪一天 */
function monthDay(date: string): string {
  const [, m, d] = date.split('-');
  return `${Number(m)}月${Number(d)}日`;
}

/** 卡片副标题：成都 · 10月1日–10月4日 · 3 人 */
export function tripSubtitle(
  trip: Pick<Trip, 'destination_city' | 'start_date' | 'end_date' | 'party_size'>,
): string {
  const range =
    trip.start_date === trip.end_date
      ? monthDay(trip.start_date)
      : `${monthDay(trip.start_date)}–${monthDay(trip.end_date)}`;
  return `${trip.destination_city} · ${range} · ${trip.party_size} 人`;
}
