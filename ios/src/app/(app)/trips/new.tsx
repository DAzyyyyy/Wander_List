// 新建行程 —— 最简版，先满足 Phase 1 第一次周四联调（A 建 trip → B 在 Studio 看到 → C 对它生成行程）。
// 完整的 Trip 输入表单（screens.md 第 4 节：目的地联想、预算滑杆、一句话补充）在 Phase 2 做。
import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, space, typography, WLButton, WLCard } from '@/core/design-system';
import type { Market } from '@/core/models';
import { ApiError } from '@/core/network/apiClient';
import { useAuth } from '@/features/auth/AuthProvider';
import { PrefSection } from '@/features/onboarding/pickers';
import { PageHeader } from '@/features/profile/PageHeader';
import { createTrip, type CreatedTrip } from '@/features/trips/createTrip';
import { addDays, formatDateLabel, todayISO } from '@/features/trips/dates';
import { Stepper } from '@/features/trips/Stepper';

const MAX_DAYS = 14;
const MAX_PARTY = 20;

export default function NewTripScreen() {
  const { market: marketParam } = useLocalSearchParams<{ market?: string }>();
  const market: Market = marketParam === 'overseas' ? 'overseas' : 'domestic';
  const [created, setCreated] = useState<CreatedTrip | null>(null);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <PageHeader title={market === 'overseas' ? '新建国外行程' : '新建国内行程'} />
      {created ? <CreatedView trip={created} /> : <TripForm market={market} onCreated={setCreated} />}
    </SafeAreaView>
  );
}

function TripForm({ market, onCreated }: { market: Market; onCreated: (t: CreatedTrip) => void }) {
  const { profile } = useAuth();
  const [city, setCity] = useState('');
  const [country, setCountry] = useState(market === 'domestic' ? 'CN' : '');
  const [startDate, setStartDate] = useState(() => addDays(todayISO(), 7));
  const [days, setDays] = useState(3);
  const [party, setParty] = useState(1);
  const [budgetYuan, setBudgetYuan] = useState(''); // 只允许整数元，提交时 ×100 转分
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const today = todayISO();
  const trimmedCity = city.trim();
  const countryOk = /^[A-Z]{2}$/.test(country);
  const canSubmit = trimmedCity.length > 0 && countryOk && !submitting;

  async function submit() {
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      const trip = await createTrip({
        title: `${trimmedCity} ${days} 天`,
        market,
        destination_city: trimmedCity,
        destination_country: country,
        start_date: startDate,
        end_date: addDays(startDate, days - 1),
        party_size: party,
        currency: 'CNY',
        budget_cents: budgetYuan ? Number(budgetYuan) * 100 : undefined,
        lodging_pref: profile?.lodging_pref,
      });
      onCreated(trip);
    } catch (e) {
      console.warn('createTrip failed', e);
      setError(e instanceof ApiError ? e.userMessage : '创建失败了，稍后再试');
      setSubmitting(false);
    }
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <PrefSection title="去哪儿">
          <TextInput
            style={styles.input}
            value={city}
            onChangeText={setCity}
            placeholder={market === 'domestic' ? '城市，比如：成都' : '城市，比如：东京'}
            placeholderTextColor={colors.inkTertiary}
            maxLength={30}
            returnKeyType="done"
          />
          {market === 'overseas' ? (
            <View style={styles.field}>
              <TextInput
                style={styles.input}
                value={country}
                onChangeText={(t) => setCountry(t.replace(/[^a-zA-Z]/g, '').toUpperCase())}
                placeholder="国家代码，比如：JP"
                placeholderTextColor={colors.inkTertiary}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={2}
              />
              <Text style={styles.hint}>两位国家代码：日本 JP、韩国 KR、泰国 TH、美国 US</Text>
            </View>
          ) : null}
        </PrefSection>

        <PrefSection title="什么时候">
          <View style={styles.field}>
            <Text style={styles.label}>出发日期</Text>
            <Stepper
              label={formatDateLabel(startDate)}
              onDecrement={() => setStartDate((d) => addDays(d, -1))}
              onIncrement={() => setStartDate((d) => addDays(d, 1))}
              canDecrement={startDate > today}
              decrementLabel="提前一天"
              incrementLabel="推后一天"
            />
          </View>
          <View style={styles.field}>
            <Text style={styles.label}>玩几天</Text>
            <Stepper
              label={`${days} 天（到 ${formatDateLabel(addDays(startDate, days - 1))}）`}
              onDecrement={() => setDays((n) => n - 1)}
              onIncrement={() => setDays((n) => n + 1)}
              canDecrement={days > 1}
              canIncrement={days < MAX_DAYS}
              decrementLabel="少一天"
              incrementLabel="多一天"
            />
          </View>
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

        <PrefSection title="总预算" hint="选填">
          <View style={styles.budgetRow}>
            <Text style={styles.currency}>¥</Text>
            <TextInput
              style={[styles.input, styles.flex]}
              value={budgetYuan}
              onChangeText={(t) => setBudgetYuan(t.replace(/\D/g, '').replace(/^0+/, ''))}
              placeholder="全部人加起来，比如 6000"
              placeholderTextColor={colors.inkTertiary}
              keyboardType="number-pad"
              maxLength={7}
            />
          </View>
        </PrefSection>
      </ScrollView>

      <View style={styles.footer}>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <WLButton label={submitting ? '创建中…' : '创建行程'} onPress={submit} disabled={!canSubmit} />
      </View>
    </KeyboardAvoidingView>
  );
}

function CreatedView({ trip }: { trip: CreatedTrip }) {
  const router = useRouter();
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.successHeader}>
        <Text style={styles.successEmoji}>🎉</Text>
        <Text style={styles.successTitle}>行程已创建</Text>
        <Text style={styles.hint}>把邀请码发给同行人，他们就能加入这个行程</Text>
      </View>
      <WLCard>
        <CopyRow label="邀请码" value={trip.invite_code} large />
      </WLCard>
      <WLCard>
        <CopyRow label="Trip ID（联调用）" value={trip.id} />
      </WLCard>
      <WLButton label="回首页" onPress={() => router.back()} />
    </ScrollView>
  );
}

function CopyRow({ label, value, large }: { label: string; value: string; large?: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await Clipboard.setStringAsync(value);
    setCopied(true);
  };
  return (
    <View style={styles.copyRow}>
      <View style={styles.flexShrink}>
        <Text style={styles.label}>{label}</Text>
        <Text style={large ? styles.inviteCode : styles.tripId} selectable>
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
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1, gap: space.xs },
  content: { padding: space.md, gap: space.lg, paddingBottom: space.xl },
  field: { gap: space.sm },
  label: { ...typography.caption, color: colors.inkSecondary },
  hint: { ...typography.caption, color: colors.inkTertiary },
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
  budgetRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  currency: { ...typography.heading, color: colors.ink },
  footer: {
    gap: space.sm,
    padding: space.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.bg,
  },
  error: { ...typography.caption, color: colors.danger, textAlign: 'center' },
  successHeader: { alignItems: 'center', gap: space.xs, paddingVertical: space.lg },
  successEmoji: { fontSize: 48 },
  successTitle: { ...typography.title, color: colors.ink },
  copyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  inviteCode: { ...typography.title, color: colors.primary, letterSpacing: 4 },
  tripId: { ...typography.caption, color: colors.ink },
  copyButton: {
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
  },
  pressed: { opacity: 0.7 },
  copyLabel: { ...typography.caption, fontWeight: '600', color: colors.primary },
});
