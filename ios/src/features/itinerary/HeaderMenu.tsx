// 行程页顶栏的菜单：一个按钮，点开后在按钮正下方竖直排开几个小圆按钮（左边带文字标签）。
// 用 Modal 做遮罩 + 按按钮的屏幕位置定位，所以不会被页面布局挤，也不是系统居中的弹窗。
// 遮罩是半透明深色：之前全透明，菜单和下面的卡片叠在一起看不清（11-28 真机反馈）。
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  useEffect,
  useMemo,
  useRef,
  useState } from 'react';
import { AccessibilityInfo,
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewInstance,
} from 'react-native';
import { cardShadow, colors, radius, space, typography } from '@/core/design-system';
import { Text } from '@/core/i18n/native';

export type HeaderMenuItem = {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  destructive?: boolean; // 删除类操作：图标和圆圈用 danger 色
};

const CIRCLE = 44;
const GAP = 12;
const STAGGER_MS = 45;

export function HeaderMenu({ items }: { items: HeaderMenuItem[] }) {
  const { width: windowWidth } = useWindowDimensions();
  const buttonRef = useRef<ViewInstance>(null);
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null);
  const [visible, setVisible] = useState(false);
  // 每个菜单项一个动画值；菜单项数量会变（比如加载完才出现「删除行程」），所以按数量重新生成
  const progress = useMemo(() => Array.from({ length: items.length }, () => new Animated.Value(0)), [items.length]);
  const backdrop = useRef(new Animated.Value(0)).current;
  const reduceMotion = useRef(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then((v) => {
      reduceMotion.current = v;
    });
  }, []);

  function open() {
    buttonRef.current?.measureInWindow((x, y, w, h) => {
      setAnchor({ top: y + h + 8, right: Math.min(windowWidth - (x + w), Math.max(8, windowWidth - 220)) });
      progress.forEach((p) => p.setValue(reduceMotion.current ? 1 : 0));
      backdrop.setValue(reduceMotion.current ? 1 : 0);
      setVisible(true);
      if (reduceMotion.current) return;
      Animated.timing(backdrop, { toValue: 1, duration: 180, useNativeDriver: true }).start();
      Animated.stagger(
        STAGGER_MS,
        progress.map((p) => Animated.timing(p, { toValue: 1, duration: 220, easing: Easing.out(Easing.back(1.4)), useNativeDriver: true })),
      ).start();
    });
  }

  // 点选项后的动作要等菜单浮层「完全关掉」再执行：iOS 不能在一个 Modal 还在关闭时弹出系统弹层
  // （ActionSheet / Alert），弹出来后整个界面的触摸会被卡住（点「导出日历」时就这样死机过）。
  // iOS 靠 Modal 的 onDismiss；安卓没有这个回调，关掉后直接执行。
  const pending = useRef<(() => void) | null>(null);
  function runPending() {
    const fn = pending.current;
    pending.current = null;
    fn?.();
  }

  function finish(then?: () => void) {
    setVisible(false);
    if (!then) return;
    pending.current = then;
    if (Platform.OS === 'ios') setTimeout(runPending, 700); // 兜底：onDismiss 万一没触发；runPending 只会执行一次
    else runPending();
  }

  function close(then?: () => void) {
    if (reduceMotion.current) {
      finish(then);
      return;
    }
    Animated.parallel([
      ...progress.map((p) => Animated.timing(p, { toValue: 0, duration: 120, useNativeDriver: true })),
      Animated.timing(backdrop, { toValue: 0, duration: 140, useNativeDriver: true }),
    ]).start(() => finish(then));
  }

  return (
    <>
      <Pressable
        ref={buttonRef}
        accessibilityRole="button"
        accessibilityLabel="更多"
        accessibilityState={{ expanded: visible }}
        onPress={open}
        hitSlop={8}
        style={styles.button}
      >
        <Ionicons name="menu" size={26} color={colors.ink} />
      </Pressable>

      <Modal visible={visible} transparent animationType="none" onRequestClose={() => close()} onDismiss={runPending} statusBarTranslucent>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: backdrop }]} />
        <Pressable style={StyleSheet.absoluteFill} onPress={() => close()} accessibilityLabel="关闭菜单" />
        {anchor ? (
          <View style={[styles.column, { top: anchor.top, right: anchor.right }]} pointerEvents="box-none">
            {items.map((item, i) => {
              const p = progress[i];
              return (
                <Animated.View
                  key={item.label}
                  style={[
                    styles.row,
                    {
                      opacity: p,
                      transform: [
                        { translateY: p.interpolate({ inputRange: [0, 1], outputRange: [-12, 0] }) },
                        { scale: p.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) },
                      ],
                    },
                  ]}
                >
                  <View style={styles.label}>
                    <Text style={[styles.labelText, item.destructive && styles.labelTextDanger]}>{item.label}</Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={item.label}
                    onPress={() => close(item.onPress)}
                    style={({ pressed }) => [styles.circle, item.destructive && styles.circleDanger, pressed && styles.circlePressed]}
                  >
                    <Ionicons name={item.icon} size={22} color={item.destructive ? colors.danger : colors.primary} />
                  </Pressable>
                </Animated.View>
              );
            })}
          </View>
        ) : null}
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  button: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  column: { position: 'absolute', alignItems: 'flex-end', gap: GAP },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  circle: {
    width: CIRCLE,
    height: CIRCLE,
    borderRadius: CIRCLE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
    ...cardShadow,
  },
  circleDanger: { backgroundColor: colors.dangerSoft },
  circlePressed: { backgroundColor: colors.primarySoft },
  backdrop: { backgroundColor: 'rgba(28,32,38,0.55)' },
  label: {
    paddingHorizontal: space.md,
    paddingVertical: space.xs + 2,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    ...cardShadow,
  },
  labelText: { ...typography.body, fontWeight: '600', color: colors.ink },
  labelTextDanger: { color: colors.danger },
});
