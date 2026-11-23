import type { ItineraryItem } from '@/core/models';

export function itineraryNavigationUrl(
  item: Pick<ItineraryItem, 'title' | 'lat' | 'lng'>,
  platform: 'ios' | 'android' | 'web',
): string {
  const label = encodeURIComponent(item.title);
  const destination = item.lat !== null && item.lng !== null
    ? `${item.lat},${item.lng}`
    : label;
  if (platform === 'android') {
    return `geo:0,0?q=${destination}${item.lat !== null && item.lng !== null ? `(${label})` : ''}`;
  }
  return `https://maps.apple.com/?daddr=${destination}&q=${label}&dirflg=w`;
}
