// 登录 / 注册（同一个页面，底部切换）。
// 成功后不需要手动跳转：AuthProvider 收到登录态变化，根路由的 Stack.Protected 自动切到 onboarding 或 (app)。
import {
  useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { colors, radius, space, typography, WLButton } from '@/core/design-system';
import { supabase } from '@/core/supabase/client';
import { authErrorMessage } from '@/features/auth/authErrors';
import { useAuth } from '@/features/auth/AuthProvider';
import { Text, TextInput } from '@/core/i18n/native';
import { useI18n } from '@/core/i18n';

type Mode = 'signIn' | 'signUp';

const MIN_PASSWORD = 6; // Supabase 默认最短密码长度

export default function SignInScreen() {
  const [mode, setMode] = useState<Mode>('signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { language, setLanguage } = useI18n();
  const { enterDemoMode } = useAuth();

  const isSignUp = mode === 'signUp';
  const trimmedEmail = email.trim();
  const canSubmit = /\S+@\S+\.\S+/.test(trimmedEmail) && password.length >= MIN_PASSWORD && !submitting;

  async function submit() {
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      if (isSignUp) {
        const { data, error } = await supabase.auth.signUp({ email: trimmedEmail, password });
        if (error) throw error;
        // 项目关掉了邮箱验证时会直接返回 session；万一又被打开，这里提示去邮箱确认
        if (!data.session) setNotice('注册成功！去邮箱点一下确认链接，然后回来登录');
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: trimmedEmail, password });
        if (error) throw error;
      }
    } catch (e) {
      setError(authErrorMessage(e as Error));
    } finally {
      setSubmitting(false);
    }
  }

  function switchMode() {
    setMode(isSignUp ? 'signIn' : 'signUp');
    setError(null);
    setNotice(null);
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <View style={styles.languageSwitch}>
          {(['zh', 'en'] as const).map((value) => (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityState={{ selected: language === value }}
              onPress={() => void setLanguage(value)}
              style={[styles.languageOption, language === value && styles.languageSelected]}
            >
              <Text style={[styles.languageText, language === value && styles.languageTextSelected]}>
                {value === 'zh' ? '中文' : 'EN'}
              </Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.header}>
          <Text style={styles.logo}>✈️</Text>
          <Text style={styles.title}>Wander List</Text>
          <Text style={styles.subtitle}>{isSignUp ? '注册一个账号，开始规划旅行' : '欢迎回来'}</Text>
        </View>

        <View style={styles.form}>
          <TextInput
            style={styles.input}
            placeholder="邮箱"
            placeholderTextColor={colors.inkTertiary}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
            returnKeyType="next"
            editable={!submitting}
          />
          <TextInput
            style={styles.input}
            placeholder={isSignUp
              ? language === 'en'
                ? `Password (at least ${MIN_PASSWORD} characters)`
                : `密码（至少 ${MIN_PASSWORD} 位）`
              : '密码'}
            placeholderTextColor={colors.inkTertiary}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            autoComplete={isSignUp ? 'new-password' : 'current-password'}
            textContentType={isSignUp ? 'newPassword' : 'password'}
            returnKeyType="go"
            onSubmitEditing={submit}
            editable={!submitting}
          />

          {error ? <Text style={styles.error}>{error}</Text> : null}
          {notice ? <Text style={styles.notice}>{notice}</Text> : null}

          <WLButton
            label={submitting ? '请稍候…' : isSignUp ? '注册' : '登录'}
            onPress={submit}
            disabled={!canSubmit}
          />
        </View>

        <Pressable onPress={switchMode} disabled={submitting} style={styles.switch}>
          <Text style={styles.switchText}>
            {isSignUp ? '已经有账号？' : '还没有账号？'}{' '}
            <Text style={styles.switchLink}>{isSignUp ? '去登录' : '注册一个'}</Text>
          </Text>
        </Pressable>

        <Pressable onPress={enterDemoMode} disabled={submitting} style={styles.demoButton}>
          <Text style={styles.demoText}>
            {language === 'en' ? 'Just browsing? Try the demo →' : '先体验一下，不用注册 →'}
          </Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  container: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: space.lg,
    gap: space.xl,
  },
  header: { alignItems: 'center', gap: space.xs },
  logo: { fontSize: 48 },
  title: { ...typography.title, color: colors.ink },
  subtitle: { ...typography.body, color: colors.inkSecondary },
  form: { gap: space.md },
  input: {
    ...typography.body,
    color: colors.ink,
    backgroundColor: colors.bgMuted,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: space.md,
    paddingVertical: 14,
  },
  error: { ...typography.caption, color: colors.danger },
  notice: { ...typography.caption, color: colors.success },
  switch: { alignItems: 'center', padding: space.sm },
  switchText: { ...typography.body, color: colors.inkSecondary },
  switchLink: { color: colors.primary, fontWeight: '600' },
  demoButton: { alignItems: 'center', padding: space.sm },
  demoText: { ...typography.caption, color: colors.inkTertiary, fontWeight: '600' },
  languageSwitch: {
    position: 'absolute',
    top: space.xl,
    right: space.lg,
    flexDirection: 'row',
    padding: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.bgMuted,
  },
  languageOption: { paddingHorizontal: space.sm, paddingVertical: 6, borderRadius: radius.pill },
  languageSelected: { backgroundColor: colors.primary },
  languageText: { ...typography.caption, color: colors.inkSecondary, fontWeight: '600' },
  languageTextSelected: { color: colors.white },
});
