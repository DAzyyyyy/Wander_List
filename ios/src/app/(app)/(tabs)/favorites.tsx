import { useCallback, useState } from 'react';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, space, typography, WLEmptyState, WLLoadingState } from '@/core/design-system';
import { BrandMark } from '@/features/brand/BrandMark';
import { TripCard } from '@/features/home/TripCard';
import { useTripLibrary } from '@/features/home/useTripLibrary';
import { Alert, Text } from '@/core/i18n/native';
import { useI18n } from '@/core/i18n';
import { COMMUNITY_TRIPS } from '@/features/community/recommendations';
import { useCommunityFavorites } from '@/features/community/useCommunityFavorites';
import { CommunityCover } from '@/features/community/CommunityCover';
import { FeedbackPressable } from '@/core/interaction/FeedbackPressable';

export default function FavoritesScreen() {
  const { items, loading, refreshing, error, refresh, toggleFavorite } = useTripLibrary();
  const { language } = useI18n();
  const [selected, setSelected] = useState<'trips' | 'community'>('trips');
  const router = useRouter();
  const { favoriteIds, toggle, refresh: refreshCommunity } = useCommunityFavorites();
  useFocusEffect(useCallback(() => { void refreshCommunity(); }, [refreshCommunity]));
  const routes = COMMUNITY_TRIPS.filter((trip) => favoriteIds.includes(trip.id));
  const favorites = items.filter((item) => item.favorite);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { refresh(); void refreshCommunity(); }} tintColor={colors.primary} />}
      >
        <View style={styles.titleRow}>
          <BrandMark size={36} />
          <Text style={styles.title}>{language === 'zh' ? '收藏' : 'Favorites'}</Text>
        </View>
        <View style={styles.tabs} accessibilityRole="tablist">
          <FeedbackPressable accessibilityRole="tab" selected={selected === 'trips'} onPress={() => setSelected('trips')} style={styles.tabButton} contentStyle={[styles.tab, selected === 'trips' && styles.tabActive]}>
            <Text style={[styles.tabText, selected === 'trips' && styles.tabTextActive]}>{language === 'zh' ? '我的行程' : 'My trips'} · {favorites.length}</Text>
          </FeedbackPressable>
          <FeedbackPressable accessibilityRole="tab" selected={selected === 'community'} onPress={() => setSelected('community')} style={styles.tabButton} contentStyle={[styles.tab, selected === 'community' && styles.tabActive]}>
            <Text style={[styles.tabText, selected === 'community' && styles.tabTextActive]}>{language === 'zh' ? '社群路线' : 'Community'} · {routes.length}</Text>
          </FeedbackPressable>
        </View>
        {selected === 'trips' ? (loading ? (
          <WLLoadingState message="正在加载收藏…" />
        ) : error ? (
          <WLEmptyState emoji="📡" title={error} actionLabel="重试" onAction={refresh} />
        ) : favorites.length === 0 ? (
          <WLEmptyState emoji="🤍" title="还没有收藏行程" message="在行程列表中向左滑动即可收藏" />
        ) : (
          <View style={styles.list}>
            {favorites.map((item) => (
              <View key={item.trip.id}>
                <TripCard trip={item.trip} photo={item.photo} favorite />
                <Text
                  accessibilityRole="button"
                  onPress={() => { void toggleFavorite(item.trip.id).catch(() => Alert.alert('操作失败', '请稍后重试')); }}
                  style={styles.remove}
                >
                  取消收藏
                </Text>
              </View>
            ))}
          </View>
        )) : (routes.length === 0 ? (
          <WLEmptyState emoji="🗺️" title={language === 'zh' ? '还没有收藏路线' : 'No saved routes yet'} message={language === 'zh' ? '在社群里点击爱心收藏路线' : 'Save a route from Community to see it here.'} />
        ) : (
          <View style={styles.list}>
            {routes.map((trip) => {
              const city = language === 'zh' ? trip.cityZh : trip.cityEn;
              return (
                <View key={trip.id} style={styles.routeCard}>
                  <Pressable accessibilityRole="button" accessibilityLabel={city} onPress={() => router.push(`/community/${trip.id}` as Href)} style={styles.routeCover}>
                    <CommunityCover trip={trip} city={city} />
                  </Pressable>
                  <View style={styles.routeBody}>
                    <Pressable accessibilityRole="button" onPress={() => router.push(`/community/${trip.id}` as Href)}>
                      <Text style={styles.routeTitle}>{city} · {trip.duration} {language === 'zh' ? '天' : 'days'}</Text>
                      <Text style={styles.routeSummary}>{language === 'zh' ? trip.summaryZh : trip.summaryEn}</Text>
                    </Pressable>
                    <Text accessibilityRole="button" onPress={() => { void toggle(trip.id).catch(() => Alert.alert('操作失败', '请稍后重试')); }} style={styles.remove}>
                      {language === 'zh' ? '取消收藏' : 'Remove from favorites'}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.md, gap: space.lg, paddingBottom: space.xl },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingTop: space.sm },
  title: { ...typography.title, color: colors.ink },
  list: { gap: space.md },
  tabs: { flexDirection: 'row', backgroundColor: colors.bgMuted, borderRadius: radius.pill, padding: 4 },
  tabButton: { flex: 1 },
  tab: { minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, paddingHorizontal: space.xs },
  tabActive: { backgroundColor: colors.primary },
  tabText: { ...typography.body, color: colors.inkSecondary, fontWeight: '600', textAlign: 'center' },
  tabTextActive: { color: colors.white },
  routeCard: { borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  routeCover: { height: 140, overflow: 'hidden' },
  routeBody: { padding: space.md, gap: space.xs },
  routeTitle: { ...typography.heading, color: colors.ink },
  routeSummary: { ...typography.caption, color: colors.inkSecondary, marginTop: space.xs },
  remove: { ...typography.caption, color: colors.danger, textAlign: 'right', paddingTop: space.xs, paddingRight: space.sm },
});
