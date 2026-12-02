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
import { colors, space, typography, WLButton, WLTag } from '@/core/design-system';
import type { LodgingPref, Pace, Profile } from '@/core/models';
import { useAuth } from '@/features/auth/AuthProvider';
import { normalizeDiet } from '@/features/onboarding/options';
import { DietPicker, InterestPicker, LodgingPicker, PacePicker, PrefSection } from '@/features/onboarding/pickers';
import { PageHeader } from '@/features/profile/PageHeader';
import type { ProfilePatch } from '@/features/profile/updateProfile';
import { useSaveProfile } from '@/features/profile/useSaveProfile';
import { Text, TextInput } from '@/core/i18n/native';
import { useI18n } from '@/core/i18n';

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((v) => b.includes(v));

export default function PreferencesScreen() {
  const { profile } = useAuth();
  // 根路由保证进到 (app) 时 profile 已加载
  if (!profile) return null;
  return <PreferencesForm profile={profile} />;
}

function PreferencesForm({ profile }: { profile: Profile }) {
  const { save, saving, error } = useSaveProfile();
  const { language } = useI18n();
  const en = language === 'en';
  const [pace, setPace] = useState<Pace>(profile.pace);
  const [interests, setInterests] = useState<string[]>(profile.interests);
  const [lodging, setLodging] = useState<LodgingPref>(profile.lodging_pref);
  const [diet, setDiet] = useState<string[]>(profile.diet);
  const [saved, setSaved] = useState(false);
  const [meals, setMeals] = useState(profile.meals_enabled ?? ['breakfast', 'lunch', 'dinner']);
  const [mealPace, setMealPace] = useState(profile.meal_pace ?? 'flexible');
  const [weekdayStart, setWeekdayStart] = useState(profile.weekday_start?.slice(0, 5) ?? '');
  const [weekdayEnd, setWeekdayEnd] = useState(profile.weekday_end?.slice(0, 5) ?? '');
  const [weekendStart, setWeekendStart] = useState(profile.weekend_start?.slice(0, 5) ?? '');
  const [weekendEnd, setWeekendEnd] = useState(profile.weekend_end?.slice(0, 5) ?? '');
  const validPair = (start: string, end: string) => (!start && !end) || (/^([01]\d|2[0-3]):[0-5]\d$/.test(start) && /^([01]\d|2[0-3]):[0-5]\d$/.test(end) && start < end);
  const timesValid = validPair(weekdayStart, weekdayEnd) && validPair(weekendStart, weekendEnd);

  // 和当前 profile 比，只提交改过的字段
  const patch = useMemo<ProfilePatch>(() => {
    const p: ProfilePatch = {};
    if (pace !== profile.pace) p.pace = pace;
    if (!sameSet(interests, profile.interests)) p.interests = interests;
    if (lodging !== profile.lodging_pref) p.lodging_pref = lodging;
    const d = normalizeDiet(diet);
    if (!sameSet(d, profile.diet)) p.diet = d;
    if (!sameSet(meals, profile.meals_enabled ?? ['breakfast', 'lunch', 'dinner'])) p.meals_enabled = meals;
    if (mealPace !== (profile.meal_pace ?? 'flexible')) p.meal_pace = mealPace;
    for (const [key, value] of Object.entries({ weekday_start: weekdayStart, weekday_end: weekdayEnd, weekend_start: weekendStart, weekend_end: weekendEnd }) as ["weekday_start" | "weekday_end" | "weekend_start" | "weekend_end", string][]) {
      if (value !== (profile[key]?.slice(0, 5) ?? '')) p[key] = value || null;
    }
    return p;
  }, [pace, interests, lodging, diet, meals, mealPace, weekdayStart, weekdayEnd, weekendStart, weekendEnd, profile]);

  const dirty = Object.keys(patch).length > 0;
  const canSave = dirty && interests.length > 0 && !saving && timesValid;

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
          <PrefSection title={en ? "Meals" : "安排三餐"} hint={en ? "Choose which meals to include in the itinerary." : "可多选，未选择的餐次不会安排"}>
            <View style={styles.tags}>{([['breakfast', en ? 'Breakfast' : '早餐'], ['lunch', en ? 'Lunch' : '午餐'], ['dinner', en ? 'Dinner' : '晚餐']] as const).map(([value, label]) => <WLTag key={value} label={label} selected={meals.includes(value)} onPress={() => edit(setMeals)(meals.includes(value) ? meals.filter((m) => m !== value) : [...meals, value])} />)}</View>
          </PrefSection>
          <PrefSection title={en ? "Preferred meal times" : "饭点偏好"}>
            <View style={styles.tags}>{([['early', en ? 'Earlier' : '早一点'], ['normal', en ? 'Regular' : '正常'], ['late', en ? 'Later' : '晚一点'], ['flexible', en ? 'Flexible' : '灵活']] as const).map(([value, label]) => <WLTag key={value} label={label} selected={mealPace === value} onPress={() => edit(setMealPace)(value)} />)}</View>
          </PrefSection>
          <PrefSection title={en ? "Daily activity hours" : "逐日游玩时间"} hint={en ? "Set start and end times for weekdays and weekends, or leave them blank to use the defaults." : "工作日和周末分别填写开始与结束时间；留空使用默认时间。"}>
            {([[en ? 'Weekday start' : '工作日开始', weekdayStart, setWeekdayStart], [en ? 'Weekday end' : '工作日结束', weekdayEnd, setWeekdayEnd], [en ? 'Weekend start' : '周末开始', weekendStart, setWeekendStart], [en ? 'Weekend end' : '周末结束', weekendEnd, setWeekendEnd]] as const).map(([label, value, setter]) => <TextInput key={label} accessibilityLabel={label} style={styles.timeInput} placeholderTextColor={colors.inkTertiary} placeholder={`${label} HH:MM`} value={value} onChangeText={edit(setter)} maxLength={5} keyboardType="numbers-and-punctuation" />)}
            {!timesValid ? <Text style={styles.error}>{en ? "Enter a valid start and end time, with the end after the start." : "请成对输入有效时间，且结束时间晚于开始时间"}</Text> : null}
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
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  timeInput: { ...typography.body, color: colors.ink, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: space.md },
  error: { ...typography.caption, color: colors.danger, textAlign: 'center' },
  savedTip: { ...typography.caption, color: colors.success, textAlign: 'center' },
});
