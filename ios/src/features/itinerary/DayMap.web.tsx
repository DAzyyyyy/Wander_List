// react-native-maps 不支持 web，这里只放个占位，保证 web 打包不报错。
import { StyleSheet, View } from 'react-native';
import { colors, typography } from '@/core/design-system';
import type { DayMapProps } from './DayMap';
import { Text } from '@/core/i18n/native';

export function DayMap(_props: DayMapProps) {
  return (
    <View style={styles.box}>
      <Text style={styles.text}>地图仅支持手机端</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bgMuted },
  text: { ...typography.body, color: colors.inkSecondary },
});
