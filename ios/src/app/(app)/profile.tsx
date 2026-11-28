// 个人资料（按低保真）：用户名 / 设置 / 修改偏好选项 / 每日记账提醒时间 / 收款方式备注。
// 偏好（节奏、兴趣、住宿、忌口）在二级页 /preferences 改；其余卡片就地修改、就地保存。
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  useRouter } from 'expo-router';
import { useRef,
  useState,
  type ReactNode } from 'react';
import { ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { cardShadow, colors, radius, space, typography, WLButton } from '@/core/design-system';
import type { Profile } from '@/core/models';
import { useAuth } from '@/features/auth/AuthProvider';
import { displayNameOf } from '@/features/home/greeting';
import { INTEREST_OPTIONS, PACE_OPTIONS } from '@/features/onboarding/options';
import { TimeStepper } from '@/features/profile/TimeStepper';
import { toHHMM } from '@/features/profile/updateProfile';
import { useSaveProfile } from '@/features/profile/useSaveProfile';
import { uploadAvatar } from '@/features/profile/avatar';
import { Alert, Text, TextInput } from '@/core/i18n/native';

export default function ProfileScreen() {
  const { session, profile } = useAuth();
  const router = useRouter();
  const { save, saving, error } = useSaveProfile();

  // 根路由保证进到 (app) 时 profile 已加载
  if (!session || !profile) return null;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.header}>
            <Text style={styles.title}>👤 个人资料</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="回首页"
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
              style={({ pressed }) => [styles.homeButton, pressed && styles.pressed]}
            >
              <Ionicons name="home" size={22} color={colors.white} />
            </Pressable>
          </View>

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <AvatarCard profile={profile} userId={session.user.id} save={save} />

          <NameCard profile={profile} email={session.user.email} save={save} />

          <Card>
            <Text style={styles.cardTitle}>设置</Text>
            <View style={styles.divider} />
            <RowLink label="通用" onPress={() => router.push('/settings')} />
          </Card>

          <Card onPress={() => router.push('/preferences')} accessibilityLabel="修改偏好选项">
            <View style={styles.rowBetween}>
              <View style={styles.flexShrink}>
                <Text style={styles.cardTitle}>修改偏好选项</Text>
                <Text style={styles.caption} numberOfLines={1}>
                  {preferenceSummary(profile)}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={colors.ink} />
            </View>
          </Card>

          <ReminderCard profile={profile} save={save} saving={saving} />

          <PaymentNoteCard profile={profile} save={save} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

type Save = ReturnType<typeof useSaveProfile>['save'];

function AvatarCard({ profile, userId, save }: { profile: Profile; userId: string; save: Save }) {
  const [uploading, setUploading] = useState(false);

  const chooseAvatar = async () => {
    if (uploading) return;
    try {
      // Expo Router 会预加载路由模块。延迟载入原生 ImagePicker，避免旧的
      // development build 因为还没编进该模块而在 App 启动时直接崩溃。
      const ImagePicker = await import('expo-image-picker');
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('需要相册权限', '请在系统设置中允许 Wander List 访问照片后再试。');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.6,
        base64: true,
        exif: false,
      });
      if (result.canceled || !result.assets[0]) return;

      setUploading(true);
      const avatarUrl = await uploadAvatar(userId, result.assets[0]);
      if (!(await save({ avatar_url: avatarUrl }))) throw new Error('保存头像失败');
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      Alert.alert(
        '头像上传失败',
        message.includes('ExponentImagePicker')
          ? '当前测试版还没有头像原生模块，请安装最新的 development build 后再试。'
          : message || '检查网络后再试一次',
      );
    } finally {
      setUploading(false);
    }
  };

  return (
    <View style={styles.avatarSection}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="更换头像"
        onPress={chooseAvatar}
        style={({ pressed }) => [styles.avatarButton, pressed && styles.pressed]}
      >
        {profile.avatar_url ? (
          <Image source={{ uri: profile.avatar_url }} style={styles.avatarImage} />
        ) : (
          <View style={styles.avatarPlaceholder}>
            <Ionicons name="person" size={44} color={colors.primary} />
          </View>
        )}
        <View style={styles.avatarBadge}>
          {uploading ? (
            <ActivityIndicator size="small" color={colors.white} />
          ) : (
            <Ionicons name="camera" size={17} color={colors.white} />
          )}
        </View>
      </Pressable>
      <Text style={styles.avatarHint}>{uploading ? '正在上传…' : '点击更换头像'}</Text>
    </View>
  );
}

/** 「刚刚好 · 美食、历史」 */
function preferenceSummary(profile: Profile): string {
  const pace = PACE_OPTIONS.find((o) => o.value === profile.pace)?.title ?? '';
  const interests = INTEREST_OPTIONS.filter((o) => profile.interests.includes(o.value))
    .map((o) => o.label.split(' ').pop())
    .join('、');
  return [pace, interests].filter(Boolean).join(' · ');
}

// ── 用户名：点一下变输入框，失焦 / 回车保存 ─────────────────────────────
function NameCard({ profile, email, save }: { profile: Profile; email?: string; save: Save }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const committing = useRef(false); // 回车会先 submit 再 blur，防止保存两次
  const shown = displayNameOf(profile, email);

  const start = () => {
    committing.current = false;
    setDraft(shown);
    setEditing(true);
  };

  const commit = async () => {
    if (committing.current) return;
    committing.current = true;
    setEditing(false);
    const name = draft.trim();
    if (name && name !== shown) await save({ display_name: name });
  };

  return (
    <Card onPress={editing ? undefined : start} accessibilityLabel="修改用户名">
      {editing ? (
        <TextInput
          style={styles.nameInput}
          value={draft}
          onChangeText={setDraft}
          onBlur={commit}
          onSubmitEditing={commit}
          placeholder="同行人看到的名字"
          placeholderTextColor={colors.inkTertiary}
          maxLength={20}
          returnKeyType="done"
          autoFocus
        />
      ) : (
        <View style={styles.rowBetween}>
          <View style={styles.flexShrink}>
            <Text style={styles.cardTitle} numberOfLines={1}>
              {shown || '用户名'}
            </Text>
            {email ? <Text style={styles.caption}>{email}</Text> : null}
          </View>
          <Ionicons name="create-outline" size={20} color={colors.inkTertiary} />
        </View>
      )}
    </Card>
  );
}

// ── 每日记账提醒时间：点一下展开 −/+，改了才出现保存 ─────────────────────
function ReminderCard({ profile, save, saving }: { profile: Profile; save: Save; saving: boolean }) {
  const current = toHHMM(profile.daily_reminder_time);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(current);

  const toggle = () => {
    setDraft(current);
    setOpen((o) => !o);
  };

  const commit = async () => {
    if (await save({ daily_reminder_time: draft })) setOpen(false);
  };

  return (
    <Card>
      <Pressable accessibilityRole="button" accessibilityLabel="修改每日记账提醒时间" onPress={toggle} style={styles.rowBetween}>
        <Text style={styles.cardTitle}>每日记账提醒时间</Text>
        <Text style={styles.timeValue}>{current}</Text>
      </Pressable>
      {open ? (
        <View style={styles.reminderEditor}>
          <Text style={styles.caption}>行程期间每天这个时间提醒你记账</Text>
          <TimeStepper value={draft} onChange={setDraft} />
          <View style={styles.reminderButtons}>
            <WLButton label="取消" variant="ghost" onPress={toggle} disabled={saving} style={styles.flex} />
            <WLButton
              label={saving ? '保存中…' : '保存'}
              onPress={commit}
              disabled={saving || draft === current}
              style={styles.flex}
            />
          </View>
        </View>
      ) : null}
    </Card>
  );
}

// ── 收款方式备注：多行输入，失焦保存 ─────────────────────────────────
function PaymentNoteCard({ profile, save }: { profile: Profile; save: Save }) {
  const current = profile.payment_note ?? '';
  const [draft, setDraft] = useState(current);
  const [savedTip, setSavedTip] = useState(false);

  const commit = async () => {
    const note = draft.trim();
    if (note === current.trim()) return;
    if (await save({ payment_note: note || null })) setSavedTip(true);
  };

  return (
    <Card>
      <View style={styles.rowBetween}>
        <Text style={styles.cardTitle}>收款方式备注</Text>
        {savedTip ? <Text style={styles.savedTip}>已保存</Text> : null}
      </View>
      <View style={styles.divider} />
      <TextInput
        style={styles.noteInput}
        value={draft}
        onChangeText={(t) => {
          setSavedTip(false);
          setDraft(t);
        }}
        onBlur={commit}
        placeholder="支付宝昵称或手机号，方便同行人转账给你"
        placeholderTextColor={colors.inkTertiary}
        maxLength={100}
        multiline
        textAlignVertical="top"
      />
      <Text style={styles.note}>收款方式只给同行人看，用来生成转账跳转，不做任何支付</Text>
    </Card>
  );
}

// ── 通用小组件 ───────────────────────────────────────────────────────
// 不直接用 WLCard：这里要让整张卡片可点 / 不可点切换，且内容全自定义
function Card({
  children,
  onPress,
  accessibilityLabel,
}: {
  children: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  if (!onPress) return <View style={styles.card}>{children}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      {children}
    </Pressable>
  );
}

function RowLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.rowBetween, styles.rowLink, pressed && styles.pressed]}
    >
      <Text style={styles.rowLabel}>{label}</Text>
      <Ionicons name="chevron-forward" size={18} color={colors.inkTertiary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1, gap: 2 },
  content: { padding: space.md, gap: space.md, paddingBottom: space.xl },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: space.sm },
  title: { ...typography.heading, color: colors.ink },
  homeButton: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.7 },
  error: { ...typography.caption, color: colors.danger },
  avatarSection: { alignItems: 'center', gap: space.sm, paddingVertical: space.sm },
  avatarButton: { width: 104, height: 104 },
  avatarImage: { width: 104, height: 104, borderRadius: 52, borderWidth: 3, borderColor: colors.surface },
  avatarPlaceholder: {
    width: 104,
    height: 104,
    borderRadius: 52,
    backgroundColor: colors.primarySoft,
    borderWidth: 3,
    borderColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarBadge: {
    position: 'absolute',
    right: -2,
    bottom: 2,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.danger,
    borderWidth: 3,
    borderColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarHint: { ...typography.caption, color: colors.inkSecondary },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: space.md,
    borderWidth: 1,
    borderColor: colors.border,
    ...cardShadow,
  },
  cardTitle: { ...typography.heading, color: colors.ink },
  caption: { ...typography.caption, color: colors.inkSecondary },
  divider: { height: 1, backgroundColor: colors.border, marginVertical: space.sm },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  rowLink: { paddingVertical: space.xs },
  rowLabel: { ...typography.body, color: colors.inkSecondary },
  nameInput: {
    ...typography.heading,
    color: colors.ink,
    borderBottomWidth: 2,
    borderBottomColor: colors.primary,
    paddingVertical: space.xs,
  },
  timeValue: { ...typography.heading, fontWeight: '400', color: colors.inkSecondary },
  reminderEditor: { marginTop: space.md, gap: space.md, alignItems: 'center' },
  reminderButtons: { flexDirection: 'row', gap: space.sm, alignSelf: 'stretch' },
  noteInput: { ...typography.body, color: colors.ink, minHeight: 120, paddingVertical: space.xs },
  note: { ...typography.caption, color: colors.inkTertiary, marginTop: space.sm },
  savedTip: { ...typography.caption, color: colors.success },
});
