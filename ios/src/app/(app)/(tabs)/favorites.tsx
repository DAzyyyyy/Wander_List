import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, space, typography, WLEmptyState, WLLoadingState } from '@/core/design-system';
import { BrandMark } from '@/features/brand/BrandMark';
import { TripCard } from '@/features/home/TripCard';
import { useTripLibrary } from '@/features/home/useTripLibrary';
import { Alert, Text } from '@/core/i18n/native';

export default function FavoritesScreen() {
  const { items, loading, refreshing, error, refresh, toggleFavorite } = useTripLibrary();
  const favorites = items.filter((item) => item.favorite);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}
      >
        <View style={styles.titleRow}>
          <BrandMark size={36} />
          <Text style={styles.title}>收藏的行程</Text>
        </View>
        {loading ? (
          <WLLoadingState message="正在加载收藏…" />
        ) : error ? (
          <WLEmptyState emoji="📡" title={error} actionLabel="重试" onAction={refresh} />
        ) : favorites.length === 0 ? (
          <WLEmptyState fill emoji="🤍" title="还没有收藏行程" message="在行程列表中向左滑动即可收藏" />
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
  list: { gap: space.md },
  remove: { ...typography.caption, color: colors.danger, textAlign: 'right', paddingTop: space.xs, paddingRight: space.sm },
});
