// Profile 设置（screens.md 第 15 节）：问卷的全部选项可改 + 每日记账提醒时间 + 收款方式备注。
// 改动后底部出现「保存」，保存成功提示「下次生成行程会用新设置」。
import { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, space, typography, WLButton } from '@/core/design-system';
import type { LodgingPref, Pace, Profile } from '@/core/models';
import { useAuth } from '@/features/auth/AuthProvider';
import { normalizeDiet } from '@/features/onboarding/options';
import { DietPicker, InterestPicker, LodgingPicker, PacePicker, PrefSection } from '@/features/onboarding/pickers';
import { rescheduleExpenseReminders } from '@/features/profile/rescheduleReminders';
import { TimeStepper } from '@/features/profile/TimeStepper';
import { toHHMM, updateProfile, type ProfilePatch } from '@/features/profile/updateProfile';

type Form = {
  displayName: string;
  pace: Pace;
  interests: string[];
  lodging: LodgingPref;
  diet: string[];
  reminderTime: string;
  paymentNote: string;
};

function formFrom(profile: Profile): Form {
  return {
    displayName: profile.display_name ?? '',
    pace: profile.pace,
    interests: profile.interests,
    lodging: profile.lodging_pref,
    diet: profile.diet,
    reminderTime: toHHMM(profile.daily_reminder_time),
    paymentNote: profile.payment_note ?? '',
  };
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((v) => b.includes(v));

/** 只提交改过的字段 */
function diff(form: Form, profile: Profile): ProfilePatch {
  const base = formFrom(profile);
  const patch: ProfilePatch = {};
  const name = form.displayName.trim();
  if (name !== base.displayName.trim()) patch.display_name = name || null;
  if (form.pace !== base.pace) patch.pace = form.pace;
  if (!sameSet(form.interests, base.interests)) patch.interests = form.interests;
  if (form.lodging !== base.lodging) patch.lodging_pref = form.lodging;
  const diet = normalizeDiet(form.diet);
  if (!sameSet(diet, base.diet)) patch.diet = diet;
  if (form.reminderTime !== base.reminderTime) patch.daily_reminder_time = form.reminderTime;
  const note = form.paymentNote.trim();
  if (note !== base.paymentNote.trim()) patch.payment_note = note || null;
  return patch;
}

export default function ProfileScreen() {
  const { session, profile } = useAuth();
  // 放在外层：保存后表单会按新 profile 重建，提示不能跟着丢
  const [justSaved, setJustSaved] = useState(false);
  // 根路由保证进到这里时 profile 已加载
  if (!session || !profile) return null;
  // key：保存后 profile 刷新（updated_at 变化）时重建表单，DietPicker 的内部状态也跟着重置
  return (
    <ProfileForm
      key={profile.updated_at}
      userId={session.user.id}
      email={session.user.email}
      profile={profile}
      saved={justSaved}
      onSavedChange={setJustSaved}
    />
  );
}

function ProfileForm({
  userId,
  email,
  profile,
  saved,
  onSavedChange,
}: {
  userId: string;
  email?: string;
  profile: Profile;
  saved: boolean;
  onSavedChange: (v: boolean) => void;
}) {
  const { refreshProfile, signOut } = useAuth();
  const [form, setForm] = useState<Form>(() => formFrom(profile));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const patch = useMemo(() => diff(form, profile), [form, profile]);
  const dirty = Object.keys(patch).length > 0;
  const canSave = dirty && form.interests.length > 0 && !saving;

  const set = <K extends keyof Form>(key: K) => (value: Form[K]) => {
    onSavedChange(false);
    setForm((f) => ({ ...f, [key]: value }));
  };

  async function save() {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
      await updateProfile(userId, patch);
      if (patch.daily_reminder_time) {
        // 通知重排失败不影响保存结果（比如用户拒绝了通知权限）
        await rescheduleExpenseReminders(patch.daily_reminder_time).catch((e) =>
          console.warn('reschedule reminders failed', e),
        );
      }
      onSavedChange(true);
      await refreshProfile(); // updated_at 变了，外层 key 变化，表单按新数据重建
    } catch (e) {
      console.warn('updateProfile failed', e);
      onSavedChange(false);
      setError('保存失败了，检查网络后再试一次');
      setSaving(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.title}>我的</Text>

          <PrefSection title="账号">
            <View style={styles.field}>
              <Text style={styles.label}>昵称</Text>
              <TextInput
                style={styles.input}
                value={form.displayName}
                onChangeText={set('displayName')}
                placeholder="同行人看到的名字"
                placeholderTextColor={colors.inkTertiary}
                maxLength={20}
              />
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>邮箱</Text>
              <Text style={styles.readonly}>{email}</Text>
            </View>
          </PrefSection>

          <PrefSection title="旅游节奏" plain>
            <PacePicker value={form.pace} onChange={set('pace')} />
          </PrefSection>

          <PrefSection title="兴趣" hint="至少选一个">
            <InterestPicker value={form.interests} onChange={set('interests')} />
          </PrefSection>

          <PrefSection title="住宿偏好">
            <LodgingPicker value={form.lodging} onChange={set('lodging')} />
          </PrefSection>

          <PrefSection title="饮食忌口">
            <DietPicker value={form.diet} onChange={set('diet')} initialNoneSelected />
          </PrefSection>

          <PrefSection title="每日记账提醒">
            <View style={styles.reminderRow}>
              <Text style={styles.reminderHint}>行程期间每天这个时间提醒你记账</Text>
              <TimeStepper value={form.reminderTime} onChange={set('reminderTime')} />
            </View>
          </PrefSection>

          <PrefSection title="收款方式备注">
            <TextInput
              style={styles.input}
              value={form.paymentNote}
              onChangeText={set('paymentNote')}
              placeholder="支付宝昵称或手机号，方便同行人转账给你"
              placeholderTextColor={colors.inkTertiary}
              maxLength={50}
            />
            <Text style={styles.note}>只给同行人看，用来生成转账跳转，我们不做任何支付</Text>
          </PrefSection>

          <WLButton label="退出登录" variant="ghost" onPress={signOut} disabled={saving} />
        </ScrollView>

        {dirty || saved || error ? (
          <View style={styles.footer}>
            {error ? <Text style={styles.error}>{error}</Text> : null}
            {saved && !dirty ? <Text style={styles.savedTip}>已保存，下次生成行程会用新设置</Text> : null}
            {dirty ? (
              <>
                {form.interests.length === 0 ? <Text style={styles.error}>兴趣至少选一个</Text> : null}
                <WLButton label={saving ? '保存中…' : '保存'} onPress={save} disabled={!canSave} />
              </>
            ) : null}
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  content: { padding: space.md, gap: space.lg, paddingBottom: space.xl },
  title: { ...typography.title, color: colors.ink, paddingTop: space.sm },
  field: { gap: space.xs },
  label: { ...typography.caption, color: colors.inkSecondary },
  readonly: { ...typography.body, color: colors.ink },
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
  reminderRow: { gap: space.md, alignItems: 'flex-start' },
  reminderHint: { ...typography.caption, color: colors.inkSecondary },
  note: { ...typography.caption, color: colors.inkTertiary },
  footer: {
    gap: space.sm,
    padding: space.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.bg,
  },
  error: { ...typography.caption, color: colors.danger, textAlign: 'center' },
  savedTip: { ...typography.caption, color: colors.success, textAlign: 'center' },
});
