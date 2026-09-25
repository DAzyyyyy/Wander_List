// Pre-onboarding 问卷 —— Task 1.3 再做三步问卷，这里先放占位，保证 Task 1.2 的三路路由能跑通。
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, space, typography, WLButton } from '@/core/design-system';
import { useAuth } from '@/features/auth/AuthProvider';
import { completeOnboarding } from '@/features/onboarding/completeOnboarding';

export default function OnboardingScreen() {
  const { session, refreshProfile, signOut } = useAuth();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function finish() {
    if (!session) return;
    setSubmitting(true);
    setError(null);
    try {
      await completeOnboarding(session.user.id, {}); // 先全用默认值
      await refreshProfile(); // onboarded_at 有值后根路由自动切到 Home
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSubmitting(false);
    }
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>先了解一下你的旅行习惯</Text>
      <Text style={styles.body}>三步问卷在 Task 1.3 实现，现在先用默认设置进入。</Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <WLButton label={submitting ? '请稍候…' : '用默认设置继续'} onPress={finish} disabled={submitting} />
      <WLButton label="退出登录" variant="ghost" onPress={signOut} disabled={submitting} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: space.lg, gap: space.md, backgroundColor: colors.bg },
  title: { ...typography.title, color: colors.ink },
  body: { ...typography.body, color: colors.inkSecondary },
  error: { ...typography.caption, color: colors.danger },
});
