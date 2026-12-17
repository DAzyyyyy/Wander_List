// 登录 / 注册（同一个页面，底部切换）。
// 成功后不需要手动跳转：AuthProvider 收到登录态变化，根路由的 Stack.Protected 自动切到 onboarding 或 (app)。
// 注册流程：signUp() 没有 session 返回（说明项目开了 Confirm email）时，切到 verify 这一步，
// 用户填邮箱收到的 6 位验证码，调 verifyOtp 确认；邮件模板要配成发 {{ .Token }}，不是确认链接。
import {
  useEffect,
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

type Mode = 'signIn' | 'signUp' | 'verify';

const MIN_PASSWORD = 6; // Supabase 默认最短密码长度
const OTP_LENGTH = 6;
const RESEND_COOLDOWN_SEC = 30; // 跟后端 email_sent 速率限制留点余量，别让用户一直点

export default function SignInScreen() {
  const [mode, setMode] = useState<Mode>('signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { language, setLanguage } = useI18n();
  const { enterDemoMode } = useAuth();

  const isSignUp = mode === 'signUp';
  const isVerify = mode === 'verify';
  const trimmedEmail = email.trim();
  const canSubmit = /\S+@\S+\.\S+/.test(trimmedEmail) && password.length >= MIN_PASSWORD && !submitting;
  const canVerify = otp.trim().length === OTP_LENGTH && !submitting;

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => setResendCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  async function submit() {
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      if (isSignUp) {
        const { data, error } = await supabase.auth.signUp({ email: trimmedEmail, password });
        if (error) throw error;
        if (!data.session) {
          // 项目开了 Confirm email：没有 session，邮箱收到的是 6 位验证码，不是链接
          setMode('verify');
          setOtp('');
          setResendCooldown(RESEND_COOLDOWN_SEC);
          setNotice(`验证码已发到 ${trimmedEmail}，填下面确认一下`);
        }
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

  async function verify() {
    if (!canVerify) return;
    setSubmitting(true);
    setError(null);
    try {
      const { error } = await supabase.auth.verifyOtp({
        email: trimmedEmail,
        token: otp.trim(),
        type: 'signup',
      });
      if (error) throw error;
      // 成功后 AuthProvider 的 onAuthStateChange 会收到新 session，根路由自动跳转，这里不用手动导航
    } catch (e) {
      setError(authErrorMessage(e as Error));
    } finally {
      setSubmitting(false);
    }
  }

  async function resend() {
    if (resendCooldown > 0 || submitting) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const { error } = await supabase.auth.resend({ type: 'signup', email: trimmedEmail });
      if (error) throw error;
      setResendCooldown(RESEND_COOLDOWN_SEC);
      setNotice('验证码已重新发送');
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

  function backToSignUp() {
    setMode('signUp');
    setOtp('');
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
          <Text style={styles.subtitle}>
            {isVerify ? '验证邮箱' : isSignUp ? '注册一个账号，开始规划旅行' : '欢迎回来'}
          </Text>
        </View>

        {isVerify ? (
          <View style={styles.form}>
            <Text style={styles.verifyHint}>
              {language === 'en'
                ? `Enter the ${OTP_LENGTH}-digit code sent to ${trimmedEmail}`
                : `输入发到 ${trimmedEmail} 的 ${OTP_LENGTH} 位验证码`}
            </Text>
            <TextInput
              style={[styles.input, styles.otpInput]}
              placeholder="000000"
              placeholderTextColor={colors.inkTertiary}
              value={otp}
              onChangeText={(value) => setOtp(value.replace(/\D/g, '').slice(0, OTP_LENGTH))}
              keyboardType="number-pad"
              autoComplete="email-otp"
              textContentType="oneTimeCode"
              maxLength={OTP_LENGTH}
              returnKeyType="go"
              onSubmitEditing={verify}
              editable={!submitting}
            />

            {error ? <Text style={styles.error}>{error}</Text> : null}
            {notice ? <Text style={styles.notice}>{notice}</Text> : null}

            <WLButton
              label={submitting ? '请稍候…' : '验证'}
              onPress={verify}
              disabled={!canVerify}
            />

            <Pressable onPress={resend} disabled={resendCooldown > 0 || submitting} style={styles.switch}>
              <Text style={[styles.switchText, resendCooldown > 0 && styles.switchTextDisabled]}>
                {resendCooldown > 0 ? `重新发送验证码（${resendCooldown}s）` : '没收到？重新发送验证码'}
              </Text>
            </Pressable>

            <Pressable onPress={backToSignUp} disabled={submitting} style={styles.switch}>
              <Text style={styles.switchText}>邮箱填错了？<Text style={styles.switchLink}>返回修改</Text></Text>
            </Pressable>
          </View>
        ) : (
          <>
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
          </>
        )}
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
  switchTextDisabled: { color: colors.inkTertiary },
  switchLink: { color: colors.primary, fontWeight: '600' },
  verifyHint: { ...typography.body, color: colors.inkSecondary, textAlign: 'center' },
  otpInput: { textAlign: 'center', letterSpacing: 8, fontSize: 24, fontWeight: '700' },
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
