// Trip 输入表单（Task 2.12，screens.md 第 4 节）：目的地联想、日期区间、人数、预算滑杆、住宿偏好、一句话补充。
// 提交 → POST /api/trips → POST /api/itinerary/generate → 生成中页面。
import {
  useLocalSearchParams,
  useRouter } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, space, typography, WLButton, WLTag } from '@/core/design-system';
import type { LodgingPref, Market } from '@/core/models';
import { ApiError } from '@/core/network/apiClient';
import { useAuth } from '@/features/auth/AuthProvider';
import { communityTripById } from '@/features/community/recommendations';
import { LodgingPicker, PrefSection } from '@/features/onboarding/pickers';
import { PageHeader } from '@/features/profile/PageHeader';
import { formatYuan, perPersonPerDay, suggestedBudget } from '@/features/trips/budget';
import { BudgetSlider } from '@/features/trips/BudgetSlider';
import { createTrip } from '@/features/trips/createTrip';
import { DateRangePicker, type DateRange } from '@/features/trips/DateRangePicker';
import { addDays, daysBetween, formatRangeLabel, todayISO } from '@/features/trips/dates';
import { DestinationField, type DestinationValue } from '@/features/trips/DestinationField';
import { startGeneration } from '@/features/trips/generate';
import { Stepper } from '@/features/trips/Stepper';
import { Text, TextInput } from '@/core/i18n/native';
import { useI18n } from '@/core/i18n';

const MAX_DAYS = 14;
const MAX_PARTY = 20;
const NOTE_MAX = 100;

function errorText(e: unknown, fallback: string): string {
  return e instanceof ApiError ? e.userMessage : fallback;
}

export default function NewTripScreen() {
  const router = useRouter();
  const { market: marketParam, reference: referenceParam } = useLocalSearchParams<{ market?: string; reference?: string }>();
  const market: Market = marketParam === 'overseas' ? 'overseas' : 'domestic';
  const { profile } = useAuth();
  const { language } = useI18n();
  const reference = communityTripById(referenceParam);

  const [dest, setDest] = useState<DestinationValue>({
    city: reference ? (language === 'zh' ? reference.cityZh : reference.cityEn) : '',
    country: market === 'domestic' ? 'CN' : null,
  });
  const [manualCountry, setManualCountry] = useState(''); // 国外城市对不上清单时手填
  const [range, setRange] = useState<DateRange>(() => {
    const start = addDays(todayISO(), 7);
    return { start, end: addDays(start, (reference?.duration ?? 3) - 1) };
  });
  const [party, setParty] = useState(1);
  // 没动过滑杆前，预算跟着人数 × 天数走建议值；动过之后就听用户的
  const [budgetTouched, setBudgetTouched] = useState(false);
  const [budgetInput, setBudgetInput] = useState(0);
  const [noBudget, setNoBudget] = useState(false);
  const [lodging, setLodging] = useState<LodgingPref>(profile?.lodging_pref ?? 'any');
  const [note, setNote] = useState('');
  const [arrival, setArrival] = useState('');
  const [departure, setDeparture] = useState('');
  const validTime = (value: string) => !value || /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
  const timesValid = validTime(arrival) && validTime(departure);

  // 行程建好但生成没启动时，重试只重发生成，不重复建 trip
  const [createdTripId, setCreatedTripId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const days = range.end ? daysBetween(range.start, range.end) + 1 : 1;
  const budget = budgetTouched ? budgetInput : suggestedBudget(party, days, market === 'overseas');
  const city = dest.city.trim();
  const country = dest.country ?? (/^[A-Z]{2}$/.test(manualCountry) ? manualCountry : null);
  const needsManualCountry = market === 'overseas' && city.length > 0 && dest.country === null;
  const canSubmit = city.length > 0 && country !== null && range.end !== null && !submitting && timesValid;

  function onBudgetChange(yuan: number) {
    setBudgetTouched(true);
    setBudgetInput(yuan);
  }

  async function submit() {
    if (!canSubmit || !range.end || !country) return;
    setSubmitting(true);
    setError(null);

    let tripId = createdTripId;
    if (!tripId) {
      try {
        const trip = await createTrip({
          title: `${city} ${days} 天`,
          market,
          destination_city: city,
          destination_country: country,
          start_date: range.start,
          end_date: range.end,
          party_size: party,
          currency: 'CNY',
          budget_cents: noBudget ? undefined : budget * 100,
          lodging_pref: lodging,
          inbound_arrival_time: arrival || undefined,
          outbound_departure_time: departure || undefined,
        });
        tripId = trip.id;
        setCreatedTripId(trip.id);
      } catch (e) {
        console.warn('createTrip failed', e);
        setError(errorText(e, '创建失败了，稍后再试'));
        setSubmitting(false);
        return;
      }
    }

    try {
      const referencePrompt = reference
        ? `参考社群路线「${reference.cityZh} ${reference.duration}日」：${reference.days.map((day) => day.stopsZh.join('、')).join('；')}`
        : '';
      const generationNote = [referencePrompt, note.trim()].filter(Boolean).join('。');
      const run = await startGeneration(tripId, false, generationNote || undefined);
      router.replace({ pathname: '/trips/[tripId]/generating', params: { tripId, runId: run.run_id } });
    } catch (e) {
      console.warn('startGeneration failed', e);
      setError(`行程已保存，但生成没启动：${errorText(e, '稍后再试')}`);
      setSubmitting(false);
    }
  }

  const buttonLabel = submitting ? '正在提交…' : createdTripId ? '重试生成行程' : '生成行程';
  // 建好 trip 后表单锁定，避免改了内容以为会生效
  const locked = createdTripId !== null;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <PageHeader title={market === 'overseas' ? '新建国外行程' : '新建国内行程'} />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          pointerEvents={locked ? 'none' : 'auto'}
        >
          {reference ? (
            <View style={styles.referenceCard}>
              <View style={styles.referenceIcon}>
                <Text style={styles.referenceEmoji}>✨</Text>
              </View>
              <View style={styles.flex}>
                <Text style={styles.referenceTitle}>{language === 'zh' ? '正在参考社群路线' : 'Using a community route'}</Text>
                <Text style={styles.referenceBody}>
                  {language === 'zh' ? reference.cityZh : reference.cityEn} · {reference.duration} {language === 'zh' ? '天' : 'days'}
                </Text>
              </View>
            </View>
          ) : null}
          <PrefSection title="去哪儿">
            <DestinationField market={market} value={dest} onChange={setDest} />
            {needsManualCountry ? (
              <View style={styles.field}>
                <TextInput
                  style={styles.input}
                  value={manualCountry}
                  onChangeText={(t) => setManualCountry(t.replace(/[^a-zA-Z]/g, '').toUpperCase())}
                  placeholder="没在列表里找到，补个国家代码，比如：JP"
                  placeholderTextColor={colors.inkTertiary}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  maxLength={2}
                />
                <Text style={styles.hint}>两位国家代码：日本 JP、韩国 KR、泰国 TH、美国 US</Text>
              </View>
            ) : null}
          </PrefSection>

          <PrefSection title="什么时候" hint={range.end ? formatRangeLabel(range.start, range.end) : undefined}>
            <DateRangePicker value={range} onChange={setRange} minDate={todayISO()} maxDays={MAX_DAYS} />
          </PrefSection>

          <PrefSection title="航班时间" hint="选填，使用目的地当地时间（24 小时制）。抵达后预留 1 小时，出发前预留 1.5 小时。">
            <TextInput style={styles.input} value={arrival} onChangeText={setArrival} placeholderTextColor={colors.inkTertiary} placeholder="首日抵达时间，例如 14:30" accessibilityLabel="首日抵达时间" maxLength={5} keyboardType="numbers-and-punctuation" />
            <TextInput style={styles.input} value={departure} onChangeText={setDeparture} placeholderTextColor={colors.inkTertiary} placeholder="末日出发时间，例如 18:00" accessibilityLabel="末日出发时间" maxLength={5} keyboardType="numbers-and-punctuation" />
            {!timesValid ? <Text style={styles.error}>请输入有效时间，格式为 HH:MM</Text> : null}
          </PrefSection>

          <PrefSection title="几个人">
            <Stepper
              label={`${party} 人`}
              onDecrement={() => setParty((n) => n - 1)}
              onIncrement={() => setParty((n) => n + 1)}
              canDecrement={party > 1}
              canIncrement={party < MAX_PARTY}
              decrementLabel="少一个人"
              incrementLabel="多一个人"
            />
          </PrefSection>

          <PrefSection title="总预算" hint="全部人加起来">
            <View style={styles.budgetHead}>
              <Text style={[styles.budgetValue, noBudget && styles.muted]}>{noBudget ? '不限' : formatYuan(budget)}</Text>
              {!noBudget ? (
                <Text style={styles.hint}>人均每天约 {formatYuan(perPersonPerDay(budget, party, days))}</Text>
              ) : null}
            </View>
            <BudgetSlider value={budget} onChange={onBudgetChange} disabled={noBudget} />
            <View style={styles.tags}>
              <WLTag label="先不设预算" tone="neutral" selected={noBudget} onPress={() => setNoBudget((v) => !v)} />
            </View>
          </PrefSection>

          <PrefSection title="住宿偏好" hint="默认用你的个人设置">
            <LodgingPicker value={lodging} onChange={setLodging} />
          </PrefSection>

          <PrefSection title="还有什么想说的" hint="选填">
            <TextInput
              style={[styles.input, styles.note]}
              value={note}
              onChangeText={setNote}
              placeholder="比如：想多吃几顿火锅，不想爬山，带着老人"
              placeholderTextColor={colors.inkTertiary}
              multiline
              maxLength={NOTE_MAX}
              textAlignVertical="top"
            />
            <Text style={[styles.hint, styles.counter]}>
              {note.length}/{NOTE_MAX}
            </Text>
          </PrefSection>
        </ScrollView>

        <View style={styles.footer}>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <WLButton label={buttonLabel} onPress={submit} disabled={!canSubmit} />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  content: { padding: space.md, gap: space.lg, paddingBottom: space.xl },
  referenceCard: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: colors.dangerSoft, borderWidth: 1, borderColor: '#E8C5BB' },
  referenceIcon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  referenceEmoji: { fontSize: 18 },
  referenceTitle: { ...typography.body, color: colors.ink, fontWeight: '700' },
  referenceBody: { ...typography.caption, color: colors.inkSecondary },
  field: { gap: space.sm },
  hint: { ...typography.caption, color: colors.inkTertiary },
  muted: { color: colors.inkTertiary },
  input: {
    ...typography.body,
    color: colors.ink,
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: space.md,
    paddingVertical: 12,
  },
  note: { minHeight: 88 },
  counter: { textAlign: 'right' },
  budgetHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  budgetValue: {
    fontSize: typography.amount.fontSize,
    lineHeight: typography.amount.lineHeight,
    fontWeight: typography.amount.fontWeight,
    fontVariant: ['tabular-nums'],
    color: colors.ink,
  },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  footer: {
    gap: space.sm,
    padding: space.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  error: { ...typography.caption, color: colors.danger, textAlign: 'center' },
});
