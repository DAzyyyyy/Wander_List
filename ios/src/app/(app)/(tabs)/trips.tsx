import { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, space, typography, WLEmptyState, WLLoadingState } from '@/core/design-system';
import { FeedbackPressable } from '@/core/interaction/FeedbackPressable';
import { BrandMark } from '@/features/brand/BrandMark';
import { useAuth } from '@/features/auth/AuthProvider';
import { SwipeTripRow } from '@/features/home/SwipeTripRow';
import { TripCard } from '@/features/home/TripCard';
import { splitTrips } from '@/features/home/tripTimeline';
import { useTripLibrary, type TripLibraryItem } from '@/features/home/useTripLibrary';
import { deleteTrip, leaveTrip } from '@/features/members/api';
import { Alert, Text } from '@/core/i18n/native';

type ListTab = 'future' | 'past';

export default function TripsTabScreen() {
  const { session } = useAuth();
  const [tab, setTab] = useState<ListTab>('future');
  const { items, loading, refreshing, error, refresh, toggleFavorite, removeLocal } = useTripLibrary();
  const groups = useMemo(() => splitTrips(items), [items]);
  const visible = groups[tab];

  function confirmRemove(item: TripLibraryItem) {
    const owner = item.trip.owner_id === session?.user.id;
    Alert.alert(
      owner ? '删除这个行程？' : '退出这个行程？',
      owner ? '行程、成员、账单和结算数据都会删除，无法恢复。' : '退出后将无法再查看同行内容。',
      [
        { text: '取消', style: 'cancel' },
        {
          text: owner ? '删除' : '退出',
          style: 'destructive',
          onPress: () => {
            void (owner ? deleteTrip(item.trip.id) : leaveTrip(item.trip.id))
              .then(() => removeLocal(item.trip.id))
              .catch(() => Alert.alert('操作失败', '请检查网络后重试'));
          },
        },
      ],
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}
      >
        <View style={styles.titleRow}>
          <BrandMark size={38} />
          <View>
            <Text style={styles.title}>我的行程</Text>
            <Text style={styles.titleCaption}>左滑可收藏或删除</Text>
          </View>
        </View>

        <View style={styles.tabs}>
          {([
            { value: 'future' as const, label: '未来行程', count: groups.future.length },
            { value: 'past' as const, label: '过去行程', count: groups.past.length },
          ]).map((item) => (
            <FeedbackPressable
              key={item.value}
              accessibilityRole="tab"
              selected={tab === item.value}
              onPress={() => setTab(item.value)}
              style={styles.tabPressable}
              contentStyle={[styles.tab, tab === item.value && styles.tabActive]}
            >
              <Text style={[styles.tabText, tab === item.value && styles.tabTextActive]}>
                {item.label} {item.count}
              </Text>
            </FeedbackPressable>
          ))}
        </View>

        {loading ? (
          <WLLoadingState message="正在加载行程…" />
        ) : error ? (
          <WLEmptyState emoji="📡" title={error} actionLabel="重试" onAction={refresh} />
        ) : visible.length === 0 ? (
          <WLEmptyState
            emoji={tab === 'future' ? '🧳' : '🗺️'}
            title={tab === 'future' ? '还没有未来行程' : '还没有过去行程'}
            message={tab === 'future' ? '回首页选国内或国外，开始规划下一站' : '完成的旅行会按日期出现在这里'}
          />
        ) : (
          <View style={styles.list}>
            {visible.map((item) => (
              <SwipeTripRow
                key={item.trip.id}
                favorite={item.favorite}
                onFavorite={() => { void toggleFavorite(item.trip.id).catch(() => Alert.alert('收藏失败', '请稍后重试')); }}
                onDelete={() => confirmRemove(item)}
              >
                <TripCard trip={item.trip} photo={item.photo} favorite={item.favorite} />
              </SwipeTripRow>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.md, gap: space.lg, paddingBottom: space.xl },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingTop: space.sm },
  title: { ...typography.title, color: colors.ink },
  titleCaption: { ...typography.caption, color: colors.inkTertiary },
  tabs: { flexDirection: 'row', backgroundColor: colors.bgMuted, borderRadius: radius.pill, padding: 4 },
  tabPressable: { flex: 1 },
  tab: { flex: 1, alignItems: 'center', paddingVertical: space.sm, borderRadius: radius.pill },
  tabActive: { backgroundColor: colors.primary },
  tabText: { ...typography.body, color: colors.inkSecondary, fontWeight: '600' },
  tabTextActive: { color: colors.white },
  list: { gap: space.md },
});
