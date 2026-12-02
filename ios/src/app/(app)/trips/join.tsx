import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';
import { router, type Href, useLocalSearchParams } from 'expo-router';
import { colors, radius, space, typography, WLButton, WLCard } from '@/core/design-system';
import { ApiError } from '@/core/network/apiClient';
import { joinTrip } from '@/features/members/api';
import { Text, TextInput } from '@/core/i18n/native';
import { useI18n } from '@/core/i18n';

const CODE_PATTERN = /^[A-HJ-NP-Z2-9]{6}$/;

export default function JoinTripScreen() {
  const params = useLocalSearchParams<{ code?: string }>();
  const { t } = useI18n();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isJoining, setIsJoining] = useState(false);
  const normalized = code.trim().toUpperCase();

  useEffect(() => {
    if (typeof params.code === 'string') {
      setCode(params.code.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase());
    }
  }, [params.code]);

  async function submit() {
    if (!CODE_PATTERN.test(normalized)) {
      setError('请输入 6 位邀请码；不包含 0、O、1、I');
      return;
    }
    setIsJoining(true);
    setError(null);
    try {
      const tripId = await joinTrip(normalized);
      router.replace(`/trips/${tripId}/members` as Href);
    } catch (e) {
      setError(e instanceof ApiError ? e.userMessage : '加入失败，请稍后重试');
    } finally {
      setIsJoining(false);
    }
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.container}
    >
      <Text style={styles.emoji}>🧳</Text>
      <Text style={styles.title}>加入同行旅程</Text>
      <Text style={styles.subtitle}>向创建者索取 6 位邀请码</Text>
      <WLCard>
        <TextInput
          accessibilityLabel={t('行程邀请码')}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={6}
          onChangeText={(value) => {
            setCode(value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase());
            setError(null);
          }}
          onSubmitEditing={submit}
          placeholderTextColor={colors.inkTertiary} placeholder="K7QX2M"
          returnKeyType="join"
          style={styles.input}
          value={code}
        />
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <WLButton
          disabled={!CODE_PATTERN.test(normalized) || isJoining}
          label={isJoining ? '正在加入…' : '加入行程'}
          onPress={submit}
          style={styles.button}
        />
        <WLButton
          label="扫码加入"
          variant="secondary"
          onPress={() => router.push('/trips/scan')}
          style={styles.button}
        />
      </WLCard>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: space.lg, gap: space.sm, backgroundColor: colors.bgMuted },
  emoji: { fontSize: 44, textAlign: 'center' },
  title: { ...typography.title, color: colors.ink, textAlign: 'center' },
  subtitle: { ...typography.body, color: colors.inkSecondary, textAlign: 'center', marginBottom: space.lg },
  input: {
    height: 64,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    color: colors.ink,
    fontSize: 24,
    fontWeight: '700',
    letterSpacing: 4,
    paddingHorizontal: space.sm,
    textAlign: 'center',
    backgroundColor: colors.bgMuted,
  },
  error: { ...typography.caption, color: colors.danger, marginTop: space.sm },
  button: { marginTop: space.md },
});
