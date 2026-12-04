import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { LayoutAnimation, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { cardShadow, colors, radius, space, typography, WLButton } from '@/core/design-system';
import { useI18n } from '@/core/i18n';
import { Text } from '@/core/i18n/native';
import { communityTripById } from '@/features/community/recommendations';
import { useCommunityFavorites } from '@/features/community/useCommunityFavorites';
import { CommunityCover } from '@/features/community/CommunityCover';
import { PlacePhoto } from '@/features/community/PlacePhoto';
import { triggerFeedback } from '@/core/interaction/pressFeedback';
import { placeHighlight } from '@/features/community/placeHighlights';
import { dayHighlight } from '@/features/community/dayHighlights';
import { PageHeader } from '@/features/profile/PageHeader';

export default function CommunityTripScreen() {
  const [selectedStops, setSelectedStops] = useState<Record<number, number>>({});
  const { guideId } = useLocalSearchParams<{ guideId: string }>();
  const router = useRouter();
  const { language } = useI18n();
  const { favoriteIds, toggle } = useCommunityFavorites();
  const trip = communityTripById(guideId);

  if (!trip) {
    return (
      <SafeAreaView style={styles.safe}>
        <PageHeader title={language === 'zh' ? '路线不存在' : 'Route not found'} />
      </SafeAreaView>
    );
  }

  const city = language === 'zh' ? trip.cityZh : trip.cityEn;
  const saved = favoriteIds.includes(trip.id);
  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <PageHeader title={`${city} · ${trip.duration} ${language === 'zh' ? '天' : 'days'}`} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.cover}>
          <CommunityCover trip={trip} city={city} market="domestic" />
          <View style={styles.coverShade}>
            <Text style={styles.coverTitle}>{language === 'zh' ? trip.summaryZh : trip.summaryEn}</Text>
            <Text style={styles.author}>{language === 'zh' ? 'Wander List 精选' : 'Curated by Wander List'}</Text>
          </View>
        </View>

        {trip.days.map((day, index) => {
          const stops = language === 'zh' ? day.stopsZh : day.stopsEn;
          const selected = selectedStops[index] ?? 0;
          const stopTip = placeHighlight(day.stopsZh[selected], language);
          return (
            <View key={day.titleZh} style={styles.dayCard}>
              <View style={styles.dayHeader}>
                <View style={styles.dayNumber}><Text style={styles.dayNumberText}>{index + 1}</Text></View>
                <View style={styles.flex}>
                  <Text style={styles.dayTitle}>Day {index + 1}</Text>
                  <Text style={styles.daySubtitle}>{language === 'zh' ? day.titleZh : day.titleEn}</Text>
                </View>
              </View>
              {dayHighlight(trip.id, index, language) && <Text style={styles.highlight}>{dayHighlight(trip.id, index, language)}</Text>}
              <View style={styles.timeline}>
                {stops.map((stop, stopIndex) => (
                  <Pressable key={stop} accessibilityRole="button" accessibilityState={{ selected: stopIndex === selected }} onPress={() => { triggerFeedback('selection'); LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut); setSelectedStops((current) => ({ ...current, [index]: stopIndex })); }} style={styles.stopRow}>
                    <View style={[styles.dot, stopIndex === selected && styles.dotActive]} />
                    <Text style={[styles.stopText, stopIndex === selected && styles.stopSelected]}>{stop}</Text>
                    <Ionicons name="chevron-forward" size={16} color={colors.inkTertiary} />
                  </Pressable>
                ))}
              </View>
              <View style={styles.placeDetail}>
                <PlacePhoto market="domestic" city={trip.cityZh} name={day.stopsZh[selected]} nameEn={day.stopsEn[selected]} language={language} />
                <Text style={styles.placeName}>{stops[selected]}</Text>
                <Text style={styles.placeTip}>{stopTip ?? (language === 'zh' ? '查看上方的当日路线建议，探索这一站。' : 'See the day’s route suggestion above for ideas for this stop.')}</Text>
              </View>
            </View>
          );
        })}

        <View style={styles.actions}>
          <WLButton
            label={saved ? (language === 'zh' ? '已收藏' : 'Saved') : (language === 'zh' ? '收藏路线' : 'Save route')}
            variant="secondary"
            onPress={() => void toggle(trip.id)}
            style={styles.flex}
          />
          <WLButton
            label={language === 'zh' ? '参考此行程' : 'Use as reference'}
            onPress={() => router.push({ pathname: '/trips/new', params: { market: 'domestic', reference: trip.id } })}
            style={styles.flex}
          />
        </View>
        <View style={styles.tip}>
          <Ionicons name="sparkles" size={18} color={colors.danger} />
          <Text style={styles.tipText}>{language === 'zh' ? 'AI 会参考这条路线的城市、天数和亮点，你仍可自由修改。' : 'AI will use this city, duration and highlights as inspiration. You can still edit everything.'}</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.md, gap: space.md, paddingBottom: space.xxl },
  cover: { height: 230, borderRadius: radius.lg, overflow: 'hidden', ...cardShadow },
  coverShade: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: space.md, paddingTop: 48, backgroundColor: 'rgba(42,47,54,0.62)' },
  coverTitle: { ...typography.heading, color: colors.white },
  author: { ...typography.caption, color: 'rgba(255,255,255,0.78)', marginTop: space.xs },
  dayCard: { padding: space.md, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, ...cardShadow },
  dayHeader: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  dayNumber: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
  dayNumberText: { ...typography.body, color: colors.white, fontWeight: '700' },
  dayTitle: { ...typography.heading, color: colors.ink },
  daySubtitle: { ...typography.caption, color: colors.inkSecondary },
  highlight: { ...typography.body, color: colors.inkSecondary, marginTop: space.sm, lineHeight: 23 },
  timeline: { marginTop: space.md, marginLeft: 19, borderLeftWidth: 2, borderLeftColor: colors.primarySoft, gap: space.md, paddingVertical: space.xs },
  stopRow: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: space.sm, marginLeft: -6 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primarySoft, borderWidth: 2, borderColor: colors.primary },
  dotActive: { backgroundColor: colors.danger, borderColor: colors.danger },
  stopText: { ...typography.body, color: colors.ink, flex: 1 },
  stopSelected: { fontWeight: '700', color: colors.danger },
  placeDetail: { marginTop: space.md, padding: space.sm, borderRadius: radius.md, backgroundColor: colors.bgMuted, gap: space.xs },
  placeName: { ...typography.heading, color: colors.ink, marginTop: space.xs },
  placeTip: { ...typography.body, color: colors.inkSecondary },
  actions: { flexDirection: 'row', gap: space.sm },
  flex: { flex: 1 },
  tip: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start', padding: space.md, borderRadius: radius.md, backgroundColor: colors.dangerSoft },
  tipText: { ...typography.caption, color: colors.inkSecondary, flex: 1 },
});
