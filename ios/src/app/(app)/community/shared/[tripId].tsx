import { useEffect, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, space, typography } from '@/core/design-system';
import { Text } from '@/core/i18n/native';
import { useI18n } from '@/core/i18n';
import { PlacePhoto } from '@/features/community/PlacePhoto';
import { CommunityCover } from '@/features/community/CommunityCover';
import { PageHeader } from '@/features/profile/PageHeader';
import { loadPublications, type Publication } from '@/features/community/publications';

export default function SharedTripScreen() {
  const { tripId } = useLocalSearchParams<{ tripId: string }>();
  const { language } = useI18n();
  const zh = language === 'zh';
  const [trip, setTrip] = useState<Publication | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  useEffect(() => { let active = true; void loadPublications().then((all) => { if (active) setTrip(all.find((p) => p.id === tripId) ?? null); }).catch(() => { if (active) setError(true); }).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, [tripId]);
  return <SafeAreaView style={styles.safe}><PageHeader title={trip?.city ?? (zh ? '分享行程' : 'Shared trip')} /><ScrollView contentContainerStyle={styles.content}>
    {loading ? <Text>{zh ? '加载中…' : 'Loading…'}</Text> : !trip ? <Text>{error ? (zh ? '加载失败，请稍后重试' : 'Unable to load trip') : (zh ? '行程不存在或已撤回' : 'Trip not found or removed')}</Text> : <>
      <View style={styles.cover}><CommunityCover city={trip.city} market={trip.market} trip={{ id: trip.id, cityZh: trip.city, cityEn: trip.city, summaryZh: trip.review, summaryEn: trip.review, duration: trip.duration, author: trip.author ?? '', likes: 0, tagsZh: [], tagsEn: [], days: [] }} /></View>
      <View style={styles.card}><Text style={styles.title}>{trip.city} · {trip.duration} {zh ? '天' : 'days'}</Text><Text style={styles.body}>{trip.author ?? (zh ? '匿名旅客' : 'Anonymous traveler')}</Text><Text style={styles.rating}>{'★'.repeat(trip.rating)}{'☆'.repeat(5 - trip.rating)}</Text><Text style={styles.body}>{trip.review}</Text></View>
      {trip.days.map((day) => <View key={day.day} style={styles.card}><Text style={styles.title}>Day {day.day}</Text>{day.stops.map((stop, index) => <View key={`${index}-${stop.title}`} style={styles.stop}><Text style={styles.body}>{stop.kind === 'meal' ? '🍽' : '📍'} {stop.title}</Text>{trip.market && <PlacePhoto city={trip.city} name={stop.title} nameEn={stop.title} market={trip.market} language={language} />}</View>)}</View>)}
    </>}
  </ScrollView></SafeAreaView>;
}
const styles = StyleSheet.create({ safe: { flex: 1, backgroundColor: colors.bg }, content: { padding: space.md, gap: space.md }, cover: { height: 210, borderRadius: radius.lg, overflow: 'hidden' }, card: { padding: space.md, gap: space.sm, backgroundColor: colors.surface, borderRadius: radius.lg }, title: { ...typography.heading, color: colors.ink }, body: { ...typography.body, color: colors.inkSecondary }, rating: { fontSize: 24, color: colors.primary }, stop: { paddingVertical: space.xs, gap: space.sm } });
