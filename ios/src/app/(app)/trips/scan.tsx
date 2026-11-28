// 扫码加入行程：解析 members.tsx 生成的二维码内容（wanderlist://trips/join?code=XXXXXX），
// 拿到 code 后带参数跳回手动输入页，复用那边现成的校验/提交逻辑，不重复实现一遍。
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { router } from 'expo-router';
import { colors, radius, space, typography, WLButton } from '@/core/design-system';
import { Text } from '@/core/i18n/native';

const CODE_PATTERN = /^[A-HJ-NP-Z2-9]{6}$/;

function extractInviteCode(scanned: string): string | null {
  try {
    const url = new URL(scanned);
    const fromQuery = url.searchParams.get('code');
    if (fromQuery && CODE_PATTERN.test(fromQuery.toUpperCase())) return fromQuery.toUpperCase();
  } catch {
    // 不是合法 URL：可能是别的二维码，或者直接就是裸的 6 位码，往下走兜底
  }
  const bare = scanned.trim().toUpperCase();
  return CODE_PATTERN.test(bare) ? bare : null;
}

export default function ScanInviteScreen() {
  const [permission, requestPermission] = useCameraPermissions();
  const [scanned, setScanned] = useState(false);
  const handledRef = useRef(false);

  function handleScan(result: BarcodeScanningResult) {
    if (handledRef.current) return;
    const code = extractInviteCode(result.data);
    if (!code) return; // 扫到不认识的码：留在扫码页，不报错打断，继续等下一次扫描
    handledRef.current = true;
    setScanned(true);
    router.replace({ pathname: '/trips/join', params: { code } });
  }

  if (!permission) {
    return <View style={styles.center} />;
  }

  if (!permission.granted) {
    return (
      <View style={styles.center}>
        <Text style={styles.emoji}>📷</Text>
        <Text style={styles.title}>需要相机权限</Text>
        <Text style={styles.message}>授权相机才能扫描同行人分享的邀请码二维码。</Text>
        <WLButton label="允许访问相机" onPress={requestPermission} style={styles.button} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={scanned ? undefined : handleScan}
      />
      <View style={styles.overlay} pointerEvents="none">
        <View style={styles.frame} />
        <Text style={styles.hint}>把邀请码二维码对准框内</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    padding: space.lg,
    backgroundColor: colors.bgMuted,
  },
  emoji: { fontSize: 44 },
  title: { ...typography.title, color: colors.ink, textAlign: 'center' },
  message: { ...typography.body, color: colors.inkSecondary, textAlign: 'center' },
  button: { marginTop: space.sm },
  overlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: space.lg },
  frame: { width: 240, height: 240, borderRadius: radius.lg, borderWidth: 3, borderColor: colors.white },
  hint: {
    ...typography.body,
    color: colors.white,
    backgroundColor: 'rgba(0,0,0,0.45)',
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.pill,
  },
});
