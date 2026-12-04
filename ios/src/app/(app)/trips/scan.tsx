import { requireOptionalNativeModule } from 'expo-modules-core';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { colors, space, typography, WLButton } from '@/core/design-system';
import { useI18n } from '@/core/i18n';
import { Text } from '@/core/i18n/native';

// The scanner is loaded only when its native module exists. Older development
// builds can still open the app and join with a code instead of crashing at startup.
export default function ScanInviteRoute() {
  const { language } = useI18n();
  if (!requireOptionalNativeModule('ExpoCamera')) {
    return (
      <View style={styles.center}>
        <Text style={styles.title}>{language === 'zh' ? '此版本暂不支持扫码' : 'Scanning is unavailable in this build'}</Text>
        <Text style={styles.message}>{language === 'zh' ? '请返回并手动输入邀请码；要使用扫码，请安装包含相机功能的新开发版。' : 'Go back and enter the invitation code manually. Install an updated development build to scan.'}</Text>
        <WLButton label={language === 'zh' ? '输入邀请码' : 'Enter invitation code'} onPress={() => router.replace('/trips/join')} />
      </View>
    );
  }
  const Scanner = require('@/features/members/ScanInviteScreen').default;
  return <Scanner />;
}
const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.lg, gap: space.md, backgroundColor: colors.bgMuted },
  title: { ...typography.heading, color: colors.ink, textAlign: 'center' },
  message: { ...typography.body, color: colors.inkSecondary, textAlign: 'center' },
});
