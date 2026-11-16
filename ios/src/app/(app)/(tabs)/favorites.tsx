// 「收藏」tab：占位，收藏功能还没做。
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, WLEmptyState } from '@/core/design-system';

export default function FavoritesTabScreen() {
  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <WLEmptyState fill emoji="🤍" title="收藏功能即将上线" message="之后可以把喜欢的景点和餐厅收藏在这里" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
});
