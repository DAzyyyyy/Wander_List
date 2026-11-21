// 「行程」tab：所有还没结束的行程。
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, space, typography, useToast, WLEmptyState, WLLoadingState } from '@/core/design-system';
import type { Trip } from '@/core/models';
import { ApiError } from '@/core/network/apiClient';
import { useAuth } from '@/features/auth/AuthProvider';
import { SwipeToDelete } from '@/features/home/SwipeToDelete';
import { TripCard } from '@/features/home/TripCard';
import { useActiveTrips } from '@/features/home/useActiveTrips';
import { deleteTrip } from '@/features/members/api';

export default function TripsTabScreen() {
  const { trips, loading, refreshing, error, refresh } = useActiveTrips();
  const { session } = useAuth();
  const toast = useToast();

  // 左滑删除：只有创建者能删（后端也会校验）；先弹确认，确认后删掉并刷新列表
  function confirmDelete(trip: Trip) {
    Alert.alert('删除整个行程？', `「${trip.title}」的行程安排、同行成员和记账数据都会被永久删除，无法恢复。`, [
      { text: '取消', style: 'cancel' },
      { text: '删除', style: 'destructive', onPress: () => void runDelete(trip) },
    ]);
  }

  async function runDelete(trip: Trip) {
    try {
      await deleteTrip(trip.id);
      toast.show('已删除行程');
      refresh();
    } catch (e) {
      console.warn('delete trip failed', e);
      toast.show(e instanceof ApiError ? e.userMessage : '删除失败，请重试');
    }
  }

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
              <SwipeToDelete
                key={trip.id}
                enabled={trip.owner_id === session?.user.id}
                onDelete={() => confirmDelete(trip)}
              >
                <TripCard trip={trip} />
              </SwipeToDelete>
            ))}
          </View>
        )}
      </ScrollView>
      {toast.node}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.md, gap: space.lg, paddingBottom: space.xl },
  title: { ...typography.title, color: colors.ink, paddingTop: space.sm },
  list: { gap: space.md },
});
