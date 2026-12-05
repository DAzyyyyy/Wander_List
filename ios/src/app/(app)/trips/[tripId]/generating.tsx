// 生成中（Task 2.13，screens.md 第 5 节）：展示 Agent 当前在干什么，不只放一个转圈。
// 轮询 GET /api/agent/runs/{runId}；成功 → 预算预览，失败 → 按原因提示并可重新生成。
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  useLocalSearchParams,
  useRouter } from 'expo-router';
import { useEffect,
  useState } from 'react';
import { ActivityIndicator,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, space, typography, WLButton } from '@/core/design-system';
import { ApiError } from '@/core/network/apiClient';
import { supabase } from '@/core/supabase/client';
import type { RunStatus } from '@/features/generation/api';
import { currentStep, progressRatio, STEPS } from '@/features/generation/progress';
import { SLOW_AFTER_MS, useGenerationRun } from '@/features/generation/useGenerationRun';
import { formatYuan } from '@/features/trips/budget';
import { daysBetween } from '@/features/trips/dates';
import { startGeneration } from '@/features/trips/generate';
import { Text } from '@/core/i18n/native';

type TripSummary = { destination_city: string; start_date: string; end_date: string; party_size: number };

/** 失败原因 → 给用户看的话。error_code 契约里还没有（已请 C 补），没有时走默认文案 */
function failureCopy(run: RunStatus): { title: string; detail: string } {
  switch (run.error_code) {
    case 'BUDGET_INFEASIBLE':
      return {
        title: '预算有点紧，排不出行程',
        detail: run.min_budget_cents
          ? `按这次的人数和天数，至少需要约 ${formatYuan(Math.ceil(run.min_budget_cents / 100))}。可以新建一个预算高一点的行程。`
          : '可以新建一个预算高一点的行程，或者少玩一天。',
      };
    case 'UNSUPPORTED_CITY':
      return { title: '这个城市暂时还不支持', detail: '我们正在接入更多城市，先试试成都吧。' };
    default:
      return { title: '这次没生成出来', detail: '可能是网络或服务开小差了，再试一次通常就好。' };
  }
}

export default function GeneratingScreen() {
  const router = useRouter();
  const { tripId, runId } = useLocalSearchParams<{ tripId: string; runId?: string }>();
  const { state, resume } = useGenerationRun(runId);
  const [trip, setTrip] = useState<TripSummary | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);

  useEffect(() => {
    supabase
      .from('trips')
      .select('destination_city,start_date,end_date,party_size')
      .eq('id', tripId)
      .single()
      .then(({ data, error }) => {
        if (error) console.warn('load trip failed', error); // 只是副标题，读不到不影响生成
        else setTrip(data as TripSummary);
      });
  }, [tripId]);

  // 成功后停一下让用户看到「全部完成」，再进预算预览
  useEffect(() => {
    if (state.phase !== 'succeeded') return;
    const itineraryId = state.run.itinerary_id ?? undefined;
    const timer = setTimeout(() => {
      router.replace({ pathname: '/trips/[tripId]/itinerary', params: { tripId, itineraryId } });
    }, 900);
    return () => clearTimeout(timer);
  }, [state, router, tripId]);

  async function regenerate() {
    setRetrying(true);
    setRetryError(null);
    try {
      const run = await startGeneration(tripId, true);
      router.setParams({ runId: run.run_id });
    } catch (e) {
      console.warn('regenerate failed', e);
      setRetryError(e instanceof ApiError ? e.userMessage : '没能重新开始，稍后再试');
    } finally {
      setRetrying(false);
    }
  }

  const succeeded = state.phase === 'succeeded';
  const step = succeeded ? STEPS.length : currentStep(state.elapsedMs, state.run?.current_node);
  const ratio = progressRatio(step, succeeded);
  const subtitle = trip
    ? `${trip.destination_city} · ${daysBetween(trip.start_date, trip.end_date) + 1} 天 · ${trip.party_size} 人`
    : null;

  if (state.phase === 'failed' || state.phase === 'unreachable') {
    const copy =
      state.phase === 'unreachable'
        ? { title: '连不上服务器', detail: '行程可能还在后台生成，检查网络后再看看。' }
        : failureCopy(state.run);
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.center}>
          <View style={[styles.badge, styles.badgeDanger]}>
            <Ionicons name={state.phase === 'unreachable' ? 'cloud-offline-outline' : 'alert'} size={32} color={colors.danger} />
          </View>
          <Text style={styles.title}>{copy.title}</Text>
          <Text style={styles.detail}>{copy.detail}</Text>
        </View>
        <View style={styles.footer}>
          {retryError ? <Text style={styles.error}>{retryError}</Text> : null}
          {state.phase === 'unreachable' ? (
            <WLButton label="再看看" onPress={resume} />
          ) : (
            <WLButton label={retrying ? '正在重新开始…' : '重新生成'} onPress={regenerate} disabled={retrying} />
          )}
          <WLButton label="回首页" variant="ghost" onPress={() => router.dismissTo('/')} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Text style={styles.title}>{succeeded ? '行程排好了' : '正在为你规划行程'}</Text>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        </View>

        <View style={styles.steps}>
          {STEPS.map((s, i) => {
            const status = i < step ? 'done' : i === step ? 'active' : 'pending';
            return (
              <View
                key={s.key}
                style={[styles.step, status === 'active' && styles.stepActive]}
                accessibilityLabel={status === 'done' ? s.done : s.active}
              >
                <StepIcon status={status} />
                <Text
                  style={[
                    styles.stepText,
                    status === 'active' && styles.stepTextActive,
                    status === 'pending' && styles.stepTextPending,
                  ]}
                >
                  {status === 'done' ? s.done : s.active}
                </Text>
              </View>
            );
          })}
        </View>

        <View
          style={styles.progress}
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: 100, now: Math.round(ratio * 100) }}
        >
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${ratio * 100}%` }]} />
          </View>
          <Text style={styles.percent}>{Math.round(ratio * 100)}%</Text>
        </View>

        <Text style={styles.detail}>
          {succeeded
            ? '马上带你看行程'
            : state.elapsedMs > SLOW_AFTER_MS
              ? '比平时久一点，Agent 还在认真排，再等等'
              : '一般 10–30 秒，离开这个页面也会继续生成'}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function StepIcon({ status }: { status: 'done' | 'active' | 'pending' }) {
  if (status === 'done') {
    return (
      <View style={[styles.icon, styles.iconDone]}>
        <Ionicons name="checkmark" size={14} color={colors.white} />
      </View>
    );
  }
  if (status === 'active') {
    return (
      <View style={styles.icon}>
        <ActivityIndicator size="small" color={colors.primary} />
      </View>
    );
  }
  return (
    <View style={styles.icon}>
      <View style={styles.dot} />
    </View>
  );
}

const ICON = 22;

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  content: { flexGrow: 1, justifyContent: 'center', padding: space.lg, gap: space.xl },
  header: { alignItems: 'center', gap: space.xs },
  title: { ...typography.heading, color: colors.ink, textAlign: 'center' },
  subtitle: { ...typography.caption, color: colors.inkSecondary },
  steps: { gap: space.sm },
  step: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.md,
    paddingVertical: 14,
    borderRadius: radius.md,
    backgroundColor: colors.bgMuted,
  },
  stepActive: { backgroundColor: colors.primarySoft },
  stepText: { ...typography.body, color: colors.inkSecondary },
  stepTextActive: { color: colors.primary, fontWeight: '600' },
  stepTextPending: { color: colors.inkTertiary },
  icon: { width: ICON, height: ICON, alignItems: 'center', justifyContent: 'center' },
  iconDone: { borderRadius: ICON / 2, backgroundColor: colors.success },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.inkTertiary, opacity: 0.5 },
  progress: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  track: { flex: 1, height: 6, borderRadius: radius.pill, backgroundColor: colors.border, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: radius.pill, backgroundColor: colors.primary },
  percent: { ...typography.caption, color: colors.inkSecondary, minWidth: 36, textAlign: 'right', fontVariant: ['tabular-nums'] },
  detail: { ...typography.caption, color: colors.inkSecondary, textAlign: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.lg },
  badge: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  badgeDanger: { backgroundColor: colors.dangerSoft },
  footer: { gap: space.sm, padding: space.md },
  error: { ...typography.caption, color: colors.danger, textAlign: 'center' },
});
