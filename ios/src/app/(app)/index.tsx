// Home —— Task 1.4 再做问候语、国内 / 国外入口和 trip 列表，这里先保留开发入口 + 退出登录。
import { Link, type Href } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { colors, space, typography, WLButton } from '@/core/design-system';
import { useAuth } from '@/features/auth/AuthProvider';

export default function HomeScreen() {
  const { session, signOut } = useAuth();

  return (
    <View style={styles.container}>
      <Text style={styles.emoji}>✈️</Text>
      <Text style={styles.title}>Wander List</Text>
      <Text style={styles.subtitle}>已登录：{session?.user.email}</Text>
      <Link href="/design-system" style={styles.link}>
        查看 Task 0.4 设计组件预览 →
      </Link>
      <Link href="/dev-check" style={styles.link}>
        Task 1.1 连通性自检 →
      </Link>
      <Link
        href={'/expense-dev-check' as Href}
        style={styles.link}
      >
        D · Phase 1 通知与转账复制自检 →
      </Link>
      <WLButton label="退出登录" variant="secondary" onPress={signOut} style={styles.signOut} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    padding: space.lg,
    backgroundColor: colors.bg,
  },
  emoji: { fontSize: 48 },
  title: { ...typography.heading, color: colors.ink },
  subtitle: { ...typography.caption, color: colors.inkSecondary },
  link: { marginTop: space.md, ...typography.body, fontWeight: '600', color: colors.primary },
  signOut: { marginTop: space.xl, alignSelf: 'stretch' },
});
