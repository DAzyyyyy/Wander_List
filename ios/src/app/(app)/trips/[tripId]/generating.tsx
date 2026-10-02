// 生成中 —— 占位版，只为 2.12 提交后有地方落。
// Task 2.13 做完整页面：轮询 GET /api/agent/runs/{runId} / 订阅 Realtime，展示当前节点的人话版本、失败态。
import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, space, typography, WLButton, WLCard } from '@/core/design-system';

export default function GeneratingScreen() {
  const router = useRouter();
  const { tripId, runId } = useLocalSearchParams<{ tripId: string; runId?: string }>();

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.hero}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.title}>正在为你规划行程…</Text>
          <Text style={styles.hint}>一般 10–30 秒</Text>
        </View>
        <WLCard>
          <CopyRow label="Trip ID（联调用）" value={tripId} />
        </WLCard>
        {runId ? (
          <WLCard>
            <CopyRow label="Run ID（联调用）" value={runId} />
          </WLCard>
        ) : null}
        <WLButton label="回首页" variant="secondary" onPress={() => router.dismissTo('/')} />
      </ScrollView>
    </SafeAreaView>
  );
}

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await Clipboard.setStringAsync(value);
    setCopied(true);
  };
  return (
    <View style={styles.copyRow}>
      <View style={styles.flexShrink}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.value} selectable>
          {value}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`复制${label}`}
        onPress={copy}
        style={({ pressed }) => [styles.copyButton, pressed && styles.pressed]}
      >
        <Text style={styles.copyLabel}>{copied ? '已复制' : '复制'}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.md, gap: space.lg },
  hero: { alignItems: 'center', gap: space.sm, paddingVertical: space.xxl },
  title: { ...typography.heading, color: colors.ink },
  hint: { ...typography.caption, color: colors.inkTertiary },
  flexShrink: { flexShrink: 1, gap: space.xs },
  label: { ...typography.caption, color: colors.inkSecondary },
  value: { ...typography.caption, color: colors.ink },
  copyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  copyButton: {
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
  },
  pressed: { opacity: 0.7 },
  copyLabel: { ...typography.caption, fontWeight: '600', color: colors.primary },
});
