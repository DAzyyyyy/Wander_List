// 设置 → 通用：账号信息 + 退出登录。
import Constants from 'expo-constants';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, space, typography, WLButton, WLCard, WLTag } from '@/core/design-system';
import { useI18n } from '@/core/i18n';
import { useAuth } from '@/features/auth/AuthProvider';
import { PageHeader } from '@/features/profile/PageHeader';
import { Text } from '@/core/i18n/native';

export default function SettingsScreen() {
  const { session, signOut } = useAuth();
  const { language, setLanguage } = useI18n();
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
        <WLCard>
          <Text style={styles.label}>语言</Text>
          <View style={styles.languages}>
            <WLTag label="简体中文" selected={language === 'zh'} onPress={() => void setLanguage('zh')} />
            <WLTag label="English" selected={language === 'en'} onPress={() => void setLanguage('en')} />
          </View>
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
  languages: { flexDirection: 'row', gap: space.sm, marginTop: space.sm },
});
