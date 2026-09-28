// 设置 → 通用：账号信息 + 退出登录。
import Constants from 'expo-constants';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, space, typography, WLButton, WLCard } from '@/core/design-system';
import { useAuth } from '@/features/auth/AuthProvider';
import { PageHeader } from '@/features/profile/PageHeader';

export default function SettingsScreen() {
  const { session, signOut } = useAuth();
  const version = Constants.expoConfig?.version;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <PageHeader title="通用" />
      <View style={styles.content}>
        <WLCard>
          <View style={styles.row}>
            <Text style={styles.label}>登录邮箱</Text>
            <Text style={styles.value} numberOfLines={1}>
              {session?.user.email}
            </Text>
          </View>
          {version ? (
            <View style={[styles.row, styles.divider]}>
              <Text style={styles.label}>版本</Text>
              <Text style={styles.value}>{version}</Text>
            </View>
          ) : null}
        </WLCard>
        <WLButton label="退出登录" variant="ghost" onPress={signOut} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.md, gap: space.lg },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.md, paddingVertical: space.xs },
  divider: { borderTopWidth: 1, borderTopColor: colors.border, marginTop: space.sm, paddingTop: space.sm },
  label: { ...typography.body, color: colors.ink },
  value: { ...typography.body, color: colors.inkSecondary, flexShrink: 1 },
});
