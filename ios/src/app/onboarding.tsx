// Pre-onboarding 问卷（注册后强制，不可跳过），两页：
//   第 1 页：旅游节奏（单选卡片）+ 兴趣（多选，至少 1 个）
//   第 2 页：住宿偏好（单选）+ 饮食忌口（多选，可填其他过敏）
// 提交后写 profiles 并打上 onboarded_at，根路由自动切到 Home。
import { useState, type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, space, typography, WLButton, WLTag } from '@/core/design-system';
import type { LodgingPref, Pace } from '@/core/models';
import { useAuth } from '@/features/auth/AuthProvider';
import { completeOnboarding } from '@/features/onboarding/completeOnboarding';
import {
  DIET_OPTIONS,
  DIET_OTHER_PREFIX,
  INTEREST_OPTIONS,
  LODGING_OPTIONS,
  PACE_OPTIONS,
} from '@/features/onboarding/options';
import { PaceCard } from '@/features/onboarding/PaceCard';

const TOTAL_STEPS = 2;

function toggle(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

export default function OnboardingScreen() {
  const { session, refreshProfile } = useAuth();
  const [step, setStep] = useState(1);

  const [pace, setPace] = useState<Pace>('balanced');
  const [interests, setInterests] = useState<string[]>([]);
  const [lodging, setLodging] = useState<LodgingPref>('hotel');
  const [diet, setDiet] = useState<string[]>([]);
  const [noRestriction, setNoRestriction] = useState(false);
  const [otherOpen, setOtherOpen] = useState(false);
  const [otherText, setOtherText] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleDiet(value: string) {
    setNoRestriction(false);
    setDiet((d) => toggle(d, value));
  }

  function chooseNoRestriction() {
    const next = !noRestriction;
    setNoRestriction(next);
    if (next) {
      setDiet([]);
      setOtherOpen(false);
      setOtherText('');
    }
  }

  function toggleOther() {
    setNoRestriction(false);
    setOtherOpen((o) => !o);
  }

  async function submit() {
    if (!session) return;
    setSubmitting(true);
    setError(null);
    const other = otherText.trim();
    try {
      await completeOnboarding(session.user.id, {
        pace,
        interests,
        lodging_pref: lodging,
        diet: otherOpen && other ? [...diet, `${DIET_OTHER_PREFIX}${other}`] : diet,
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
              <Section title="你喜欢怎样的旅游节奏？" plain>
                <View style={styles.paceList}>
                  {PACE_OPTIONS.map((o) => (
                    <PaceCard key={o.value} option={o} selected={pace === o.value} onPress={() => setPace(o.value)} />
                  ))}
                </View>
              </Section>

              <Section title="对什么感兴趣？" hint="可多选，至少选一个">
                <View style={styles.tags}>
                  {INTEREST_OPTIONS.map((o) => (
                    <WLTag
                      key={o.value}
                      label={o.label}
                      selected={interests.includes(o.value)}
                      onPress={() => setInterests((l) => toggle(l, o.value))}
                    />
                  ))}
                </View>
              </Section>
            </>
          ) : (
            <>
              <Section title="住宿偏好">
                <View style={styles.tags}>
                  {LODGING_OPTIONS.map((o) => (
                    <WLTag
                      key={o.value}
                      label={o.label}
                      selected={lodging === o.value}
                      onPress={() => setLodging(o.value)}
                    />
                  ))}
                </View>
              </Section>

              <Section title="饮食忌口" hint="可多选">
                <View style={styles.tags}>
                  {DIET_OPTIONS.map((o) => (
                    <WLTag
                      key={o.value}
                      label={o.label}
                      selected={diet.includes(o.value)}
                      onPress={() => toggleDiet(o.value)}
                    />
                  ))}
                  <WLTag label="其他过敏" selected={otherOpen} onPress={toggleOther} />
                  <WLTag label="无特殊忌口" selected={noRestriction} onPress={chooseNoRestriction} />
                </View>
                {otherOpen ? (
                  <TextInput
                    style={styles.input}
                    placeholder="比如：花生、芒果"
                    placeholderTextColor={colors.inkTertiary}
                    value={otherText}
                    onChangeText={setOtherText}
                    maxLength={50}
                    returnKeyType="done"
                    autoFocus
                  />
                ) : null}
              </Section>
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

// plain：内容自己就是卡片（节奏卡片）时不再套浅底容器，避免两层内边距
function Section({
  title,
  hint,
  plain,
  children,
}: {
  title: string;
  hint?: string;
  plain?: boolean;
  children: ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {hint ? <Text style={styles.sectionHint}>{hint}</Text> : null}
      </View>
      <View style={plain ? undefined : styles.sectionBody}>{children}</View>
    </View>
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
  section: { gap: space.sm },
  sectionHeader: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm },
  sectionTitle: { ...typography.heading, color: colors.ink },
  sectionHint: { ...typography.caption, color: colors.inkTertiary },
  sectionBody: { backgroundColor: colors.bgMuted, borderRadius: radius.lg, padding: space.md, gap: space.md },
  paceList: { gap: space.md },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  input: {
    ...typography.body,
    color: colors.ink,
    backgroundColor: colors.bg,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: space.md,
    paddingVertical: 12,
  },
  error: { ...typography.caption, color: colors.danger, textAlign: 'center' },
  footer: {
    flexDirection: 'row',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingTop: space.sm,
    paddingBottom: space.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.bg,
  },
  footerMain: { flex: 1 },
});
