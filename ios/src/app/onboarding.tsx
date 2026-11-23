// Pre-onboarding 问卷（注册后强制，不可跳过），两页：
//   第 1 页：旅游节奏（单选卡片）+ 兴趣（多选，至少 1 个）
//   第 2 页：住宿偏好（单选）+ 饮食忌口（多选，可填其他过敏）
// 提交后写 profiles 并打上 onboarded_at，根路由自动切到 Home。
// 选择控件在 features/onboarding/pickers.tsx，和 Profile 设置页共用。
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, space, typography, WLButton } from '@/core/design-system';
import type { LodgingPref, Pace } from '@/core/models';
import { useAuth } from '@/features/auth/AuthProvider';
import { completeOnboarding } from '@/features/onboarding/completeOnboarding';
import { normalizeDiet } from '@/features/onboarding/options';
import { Text } from '@/core/i18n/native';
import {
  DietPicker,
  InterestPicker,
  LodgingPicker,
  PacePicker,
  PrefSection,
} from '@/features/onboarding/pickers';

const TOTAL_STEPS = 2;

export default function OnboardingScreen() {
  const { session, refreshProfile } = useAuth();
  const [step, setStep] = useState(1);

  const [pace, setPace] = useState<Pace>('balanced');
  const [interests, setInterests] = useState<string[]>([]);
  const [lodging, setLodging] = useState<LodgingPref>('hotel');
  const [diet, setDiet] = useState<string[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!session) return;
    setSubmitting(true);
    setError(null);
    try {
      await completeOnboarding(session.user.id, {
        pace,
        interests,
        lodging_pref: lodging,
        diet: normalizeDiet(diet),
      });
      await refreshProfile(); // onboarded_at 有值后根路由自动切到 Home
    } catch (e) {
      setError('保存失败了，检查网络后再试一次');
      console.warn('completeOnboarding failed', e);
      setSubmitting(false);
    }
  }

  const canNext = interests.length > 0;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.header}>
            <View style={styles.progress}>
              {Array.from({ length: TOTAL_STEPS }, (_, i) => (
                <View key={i} style={[styles.progressBar, i < step && styles.progressBarOn]} />
              ))}
            </View>
            <Text style={styles.title}>简单自我介绍一下吧！</Text>
            <Text style={styles.subtitle}>我们会按你的习惯排行程，之后随时能在「我的」里改</Text>
          </View>

          {step === 1 ? (
            <>
              <PrefSection title="你喜欢怎样的旅游节奏？" plain>
                <PacePicker value={pace} onChange={setPace} />
              </PrefSection>
              <PrefSection title="对什么感兴趣？" hint="可多选，至少选一个">
                <InterestPicker value={interests} onChange={setInterests} />
              </PrefSection>
            </>
          ) : (
            <>
              <PrefSection title="住宿偏好">
                <LodgingPicker value={lodging} onChange={setLodging} />
              </PrefSection>
              <PrefSection title="饮食忌口" hint="可多选">
                <DietPicker value={diet} onChange={setDiet} />
              </PrefSection>
            </>
          )}

          {error ? <Text style={styles.error}>{error}</Text> : null}
        </ScrollView>

        <View style={styles.footer}>
          {step === 1 ? (
            <WLButton label="下一步" onPress={() => setStep(2)} disabled={!canNext} style={styles.footerMain} />
          ) : (
            <>
              <WLButton label="上一步" variant="ghost" onPress={() => setStep(1)} disabled={submitting} />
              <WLButton
                label={submitting ? '保存中…' : '完成'}
                onPress={submit}
                disabled={submitting}
                style={styles.footerMain}
              />
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  content: { padding: space.md, gap: space.lg, paddingBottom: space.xl },
  header: { gap: space.sm, paddingTop: space.sm },
  progress: { flexDirection: 'row', gap: space.xs, marginBottom: space.sm },
  progressBar: { flex: 1, height: 4, borderRadius: radius.pill, backgroundColor: colors.border },
  progressBarOn: { backgroundColor: colors.primary },
  title: { ...typography.title, color: colors.ink },
  subtitle: { ...typography.caption, color: colors.inkSecondary },
  error: { ...typography.caption, color: colors.danger, textAlign: 'center' },
  footer: {
    flexDirection: 'row',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingTop: space.sm,
    paddingBottom: space.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  footerMain: { flex: 1 },
});
