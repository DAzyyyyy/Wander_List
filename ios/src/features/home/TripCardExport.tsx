import { useEffect, useRef, useState } from 'react';
import { ActionSheetIOS, Platform, Share, StyleSheet, View, type ViewInstance } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { colors, space, typography, WLButton } from '@/core/design-system';
import { Alert, Text } from '@/core/i18n/native';
import { useI18n } from '@/core/i18n';
import { exportTripToCalendar } from '@/features/calendar/exportCalendar';
import { loadItinerary } from '@/features/itinerary/api';
import { dayDateLabel, groupByDay, withEmptyDays } from '@/features/itinerary/format';
import type { LoadResult } from '@/features/itinerary/offlineCache';

export function TripCardExport({ tripId }: { tripId: string }) {
  const { language } = useI18n();
  const zh = language === 'zh';
  const [data, setData] = useState<LoadResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [readyToCapture, setReadyToCapture] = useState(false);
  const cardRef = useRef<ViewInstance>(null);
  useEffect(() => {
    if (!readyToCapture || !data) return;
    const timer = setTimeout(() => { void (async () => {
      try {
        if (!cardRef.current) throw new Error('No share card');
        const url = await captureRef(cardRef, { format: 'png', quality: 1, result: 'tmpfile' });
        await Share.share({ title: data.trip.title, url });
      } catch { Alert.alert(zh ? '导出失败，请重试' : 'Export failed. Please try again.'); }
      finally { setReadyToCapture(false); setBusy(false); }
    })(); }, 200);
    return () => clearTimeout(timer);
  }, [readyToCapture, data, zh]);
  async function run(kind: 'image' | 'calendar') {
    if (busy) return;
    setBusy(true);
    try {
      const result = await loadItinerary(tripId);
      if (!result.itinerary || result.items.length === 0) { Alert.alert(zh ? '行程还没有可导出的安排' : 'There are no itinerary items to export.'); setBusy(false); return; }
      if (kind === 'calendar') {
        const exported = await exportTripToCalendar(tripId, result.trip, result.items);
        Alert.alert(zh ? '日历导出完成' : 'Calendar export complete', zh ? `已导出 ${exported.created} 项，失败 ${exported.failed} 项。` : `Exported ${exported.created}; failed ${exported.failed}.`);
        setBusy(false);
      } else { setData(result); setReadyToCapture(true); }
    } catch { setBusy(false); Alert.alert(zh ? '导出失败，请检查网络及日历权限后重试' : 'Export failed. Check your connection and calendar permissions.'); }
  }
  function open() {
    if (Platform.OS === 'ios') ActionSheetIOS.showActionSheetWithOptions({ title: zh ? '导出行程' : 'Export itinerary', options: [zh ? '导出图片' : 'Share as image', zh ? '导出到日历' : 'Export to calendar', zh ? '取消' : 'Cancel'], cancelButtonIndex: 2 }, (index) => { if (index === 0) void run('image'); if (index === 1) void run('calendar'); });
    else Alert.alert(zh ? '导出行程' : 'Export itinerary', undefined, [{ text: zh ? '导出图片' : 'Share as image', onPress: () => void run('image') }, { text: zh ? '导出到日历' : 'Export to calendar', onPress: () => void run('calendar') }, { text: zh ? '取消' : 'Cancel', style: 'cancel' }]);
  }
  const days = data ? withEmptyDays(groupByDay(data.items), data.trip.start_date, data.trip.end_date) : [];
  return <View style={styles.flex}>
    <WLButton compact variant="secondary" label={busy ? (zh ? '处理中…' : 'Working…') : (zh ? '导出' : 'Export')} disabled={busy} onPress={open} />
    {data && <View ref={cardRef} collapsable={false} style={styles.exportCard}><Text style={styles.title}>{data.trip.title}</Text>{days.map((day) => <View key={day.dayIndex}><Text style={styles.day}>Day {day.dayIndex} · {dayDateLabel(data.trip.start_date, day.dayIndex)}</Text>{day.items.map((item) => <Text key={item.id} style={styles.item}>{item.start_time?.slice(0, 5)}  {item.title}</Text>)}</View>)}</View>}
  </View>;
}
const styles = StyleSheet.create({ flex: { flex: 1 }, exportCard: { position: 'absolute', left: -10000, top: 0, width: 390, padding: 24, gap: 12, backgroundColor: colors.bg }, title: { ...typography.title, color: colors.ink }, day: { ...typography.heading, color: colors.primary, marginTop: space.sm }, item: { ...typography.body, color: colors.ink, marginTop: space.xs } });
