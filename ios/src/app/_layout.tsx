// 根路由：按登录态三路分流（Expo Router Stack.Protected，SDK 53+ 的推荐写法）
//   未登录               → sign-in
//   已登录，未做完问卷    → onboarding（profiles.onboarded_at 为空）
//   已登录，做完问卷      → (app)
// design-system / dev-check 是开发用页面，不受登录态限制。
import {
  Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { StyleSheet,
  View,
} from 'react-native';
import { colors, space, typography, WLButton, WLLoadingState } from '@/core/design-system';
import { LanguageProvider } from '@/core/i18n';
import { AuthProvider, useAuth } from '@/features/auth/AuthProvider';
import { useExpenseNotificationNavigation } from '@/features/expenses/notifications/useExpenseNotificationNavigation';
import { Text } from '@/core/i18n/native';

// 恢复会话期间保持启动图，避免先闪一下登录页再跳 Home
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  return (
    <LanguageProvider>
      <AuthProvider>
        <RootNavigator />
      </AuthProvider>
    </LanguageProvider>
  );
}

function RootNavigator() {
  useExpenseNotificationNavigation();

  const { session, profile, isLoading, profileError, refreshProfile, signOut } = useAuth();
  useEffect(() => {
    if (!isLoading) SplashScreen.hideAsync();
  }, [isLoading]);

  const onboarded = !!profile?.onboarded_at;
  const showProfileError = !!session && !profile && !!profileError;

  // Stack 必须一直渲染：先渲染别的再挂 Stack，Expo Router 会丢掉初始 URL
  // （比如没登录直接打开 /design-system 会被弹回 /sign-in）。
  // 加载中 / 出错改成盖在上面的遮罩，同时挡住 guard 还没算准时的中间跳转。
  return (
    <View style={styles.root}>
      <Stack screenOptions={{ headerShown: false }}>
        {/* SDK 58：guard 变化时不写 redirectTo 的话，Expo Router 会随便跳到「锚点或第一个可用页面」，
            真机上登录后落到了 dev-check。每个入口都显式写清楚被挡下后去哪。 */}
        <Stack.Protected guard={!session} redirectTo={onboarded ? '/' : '/onboarding'}>
          <Stack.Screen name="sign-in" />
        </Stack.Protected>

        <Stack.Protected guard={!!session && !onboarded} redirectTo={session ? '/' : '/sign-in'}>
          <Stack.Screen name="onboarding" />
        </Stack.Protected>

        <Stack.Protected guard={!!session && onboarded} redirectTo={session ? '/onboarding' : '/sign-in'}>
          <Stack.Screen name="(app)" />
        </Stack.Protected>

        <Stack.Screen name="design-system" />
        <Stack.Screen name="dev-check" />
      </Stack>

      {isLoading ? <WLLoadingState fill style={styles.overlay} /> : null}

      {!isLoading && showProfileError ? (
        <View style={[styles.overlay, styles.center]}>
          <Text style={styles.errorTitle}>加载个人信息失败</Text>
          <Text style={styles.errorBody}>检查网络后重试</Text>
          <WLButton label="重试" onPress={refreshProfile} style={styles.button} />
          <WLButton label="退出登录" variant="ghost" onPress={signOut} style={styles.button} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  overlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: space.lg,
    gap: space.sm,
    backgroundColor: colors.bg,
  },
  errorTitle: { ...typography.heading, color: colors.ink },
  errorBody: { ...typography.body, color: colors.inkSecondary },
  button: { alignSelf: 'stretch', marginTop: space.sm },
});
