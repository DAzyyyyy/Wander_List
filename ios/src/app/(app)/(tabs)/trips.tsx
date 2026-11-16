// 「行程」tab：所有还没结束的行程。
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, space, typography, WLEmptyState, WLLoadingState } from '@/core/design-system';
import { TripCard } from '@/features/home/TripCard';
import { useActiveTrips } from '@/features/home/useActiveTrips';

export default function TripsTabScreen() {
  const { trips, loading, refreshing, error, refresh } = useActiveTrips();

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}
      >
        <Text style={styles.title}>我的行程</Text>
        {loading ? (
          <WLLoadingState message="正在加载行程…" />
        ) : error ? (
          <WLEmptyState emoji="📡" title={error} actionLabel="重试" onAction={refresh} />
        ) : trips.length === 0 ? (
          <WLEmptyState emoji="🧳" title="还没有行程" message="回首页选国内或国外，几分钟排好一趟旅行" />
        ) : (
          <View style={styles.list}>
            {trips.map((trip) => (
              <TripCard key={trip.id} trip={trip} />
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
  title: { ...typography.title, color: colors.ink, paddingTop: space.sm },
  list: { gap: space.md },
});
