// 修改偏好选项（从「个人资料」进来）：和问卷同一套卡片 / 标签，改完保存。
// 保存后提示「下次生成行程会用新设置」（screens.md 第 15 节）。
import {
  useMemo,
  useState } from 'react';
import { KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, space, typography, WLButton } from '@/core/design-system';
import type { LodgingPref, Pace, Profile } from '@/core/models';
import { useAuth } from '@/features/auth/AuthProvider';
import { normalizeDiet } from '@/features/onboarding/options';
import { DietPicker, InterestPicker, LodgingPicker, PacePicker, PrefSection } from '@/features/onboarding/pickers';
import { PageHeader } from '@/features/profile/PageHeader';
import type { ProfilePatch } from '@/features/profile/updateProfile';
import { useSaveProfile } from '@/features/profile/useSaveProfile';
import { Text } from '@/core/i18n/native';

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((v) => b.includes(v));

export default function PreferencesScreen() {
  const { profile } = useAuth();
  // 根路由保证进到 (app) 时 profile 已加载
  if (!profile) return null;
  return <PreferencesForm profile={profile} />;
}

function PreferencesForm({ profile }: { profile: Profile }) {
  const { save, saving, error } = useSaveProfile();
  const [pace, setPace] = useState<Pace>(profile.pace);
  const [interests, setInterests] = useState<string[]>(profile.interests);
  const [lodging, setLodging] = useState<LodgingPref>(profile.lodging_pref);
  const [diet, setDiet] = useState<string[]>(profile.diet);
  const [saved, setSaved] = useState(false);

  // 和当前 profile 比，只提交改过的字段
  const patch = useMemo<ProfilePatch>(() => {
    const p: ProfilePatch = {};
    if (pace !== profile.pace) p.pace = pace;
    if (!sameSet(interests, profile.interests)) p.interests = interests;
    if (lodging !== profile.lodging_pref) p.lodging_pref = lodging;
    const d = normalizeDiet(diet);
    if (!sameSet(d, profile.diet)) p.diet = d;
    return p;
  }, [pace, interests, lodging, diet, profile]);

  const dirty = Object.keys(patch).length > 0;
  const canSave = dirty && interests.length > 0 && !saving;

  const edit =
    <T,>(setter: (v: T) => void) =>
    (v: T) => {
      setSaved(false);
      setter(v);
    };

  async function submit() {
    if (!canSave) return;
    if (await save(patch)) setSaved(true);
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <PageHeader title="修改偏好选项" />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <PrefSection title="旅游节奏" plain>
            <PacePicker value={pace} onChange={edit(setPace)} />
          </PrefSection>
          <PrefSection title="兴趣" hint="可多选，至少选一个">
            <InterestPicker value={interests} onChange={edit(setInterests)} />
          </PrefSection>
          <PrefSection title="住宿偏好">
            <LodgingPicker value={lodging} onChange={edit(setLodging)} />
          </PrefSection>
          <PrefSection title="饮食忌口" hint="可多选">
            <DietPicker value={diet} onChange={edit(setDiet)} initialNoneSelected />
          </PrefSection>
        </ScrollView>

        <View style={styles.footer}>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {dirty && interests.length === 0 ? <Text style={styles.error}>兴趣至少选一个</Text> : null}
          {saved && !dirty ? <Text style={styles.savedTip}>已保存，下次生成行程会用新设置</Text> : null}
          <WLButton label={saving ? '保存中…' : '保存'} onPress={submit} disabled={!canSave} />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  content: { padding: space.md, gap: space.lg, paddingBottom: space.xl },
  footer: {
    gap: space.sm,
    padding: space.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  error: { ...typography.caption, color: colors.danger, textAlign: 'center' },
  savedTip: { ...typography.caption, color: colors.success, textAlign: 'center' },
});
