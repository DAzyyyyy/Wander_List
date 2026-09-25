// 根路由：按登录态三路分流（Expo Router Stack.Protected，SDK 53+ 的推荐写法）
//   未登录               → sign-in
//   已登录，未做完问卷    → onboarding（profiles.onboarded_at 为空）
//   已登录，做完问卷      → (app)
// design-system / dev-check 是开发用页面，不受登录态限制。
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { colors, space, typography, WLButton } from '@/core/design-system';
import { AuthProvider, useAuth } from '@/features/auth/AuthProvider';

// 恢复会话期间保持启动图，避免先闪一下登录页再跳 Home
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  return (
    <AuthProvider>
      <RootNavigator />
    </AuthProvider>
  );
}

function RootNavigator() {
  const { session, profile, isLoading, profileError, refreshProfile, signOut } = useAuth();

  useEffect(() => {
    if (!isLoading) SplashScreen.hideAsync();
  }, [isLoading]);

  // 刚登录 / 注册完、profile 还在路上：不渲染路由，否则会先闪一下 onboarding
  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (session && !profile && profileError) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorTitle}>加载个人信息失败</Text>
        <Text style={styles.errorBody}>检查网络后重试</Text>
        <WLButton label="重试" onPress={refreshProfile} style={styles.button} />
        <WLButton label="退出登录" variant="ghost" onPress={signOut} style={styles.button} />
      </View>
    );
  }

  const onboarded = !!profile?.onboarded_at;

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!session}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>

      <Stack.Protected guard={!!session && !onboarded}>
        <Stack.Screen name="onboarding" />
      </Stack.Protected>

      <Stack.Protected guard={!!session && onboarded}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>

      <Stack.Screen name="design-system" />
      <Stack.Screen name="dev-check" />
    </Stack>
  );
}

const styles = StyleSheet.create({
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
