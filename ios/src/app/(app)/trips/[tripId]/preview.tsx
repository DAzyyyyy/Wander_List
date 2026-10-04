// 预算预览 —— 占位版，只为 2.13 生成成功后有地方落。
// Task 2.14 做完整页面：GET /api/itinerary/{itineraryId}/estimate 四段 breakdown + 人均，「查看详细行程」进卡片页。
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, space, typography, WLButton } from '@/core/design-system';

export default function PreviewScreen() {
  const router = useRouter();
  const { tripId, itineraryId } = useLocalSearchParams<{ tripId: string; itineraryId?: string }>();

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.center}>
        <Text style={styles.title}>行程已生成</Text>
        <Text style={styles.hint}>预算预览在 Task 2.14 做</Text>
        {itineraryId ? (
          <Text style={styles.hint} selectable>
            Itinerary ID：{itineraryId}
          </Text>
        ) : null}
      </View>
      <View style={styles.footer}>
        <WLButton
          label="查看详细行程"
          onPress={() => router.replace({ pathname: '/trips/[tripId]/itinerary', params: { tripId } })}
        />
        <WLButton label="回首页" variant="ghost" onPress={() => router.dismissTo('/')} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.sm, padding: space.lg },
  title: { ...typography.heading, color: colors.ink },
  hint: { ...typography.caption, color: colors.inkTertiary, textAlign: 'center' },
  footer: { padding: space.md, gap: space.sm },
});
