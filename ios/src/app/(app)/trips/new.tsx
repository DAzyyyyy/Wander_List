// Trip 输入表单（screens.md 第 4 节）在 Phase 2 做。先放占位，让 Home 的国内 / 国外入口有地方去。
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, space, WLButton, WLEmptyState } from '@/core/design-system';

export default function NewTripScreen() {
  const router = useRouter();
  const { market } = useLocalSearchParams<{ market?: string }>();
  const label = market === 'overseas' ? '国外' : '国内';

  return (
    <SafeAreaView style={styles.safe}>
      <WLEmptyState
        fill
        emoji={market === 'overseas' ? '✈️' : '🏯'}
        title={`新建${label}行程`}
        message="行程输入表单在 Phase 2 做，敬请期待"
      />
      <View style={styles.footer}>
        <WLButton label="返回" variant="ghost" onPress={() => router.back()} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  footer: { padding: space.md },
});
