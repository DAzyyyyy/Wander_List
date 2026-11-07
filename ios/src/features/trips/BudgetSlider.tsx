// 总预算滑杆。用 PanResponder 自己画，不引原生 slider；刻度换算在 budget.ts。
import { useRef, useState } from 'react';
import { PanResponder, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { colors, radius } from '@/core/design-system';
import { budgetToRatio, formatYuan, ratioToBudget } from './budget';

const THUMB = 28;
const NUDGE = 0.02; // 读屏「增大 / 减小」一次挪多少

type Props = {
  value: number; // 元
  onChange: (yuan: number) => void;
  disabled?: boolean;
};

export function BudgetSlider({ value, onChange, disabled = false }: Props) {
  const [width, setWidth] = useState(0);
  const track = useRef({ width: 0, startRatio: 0 });
  // PanResponder 只创建一次，最新的 value / onChange 从 ref 里读
  const latest = useRef({ value, onChange, disabled });
  latest.current = { value, onChange, disabled };

  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !latest.current.disabled,
      onMoveShouldSetPanResponder: () => !latest.current.disabled,
      onStartShouldSetPanResponderCapture: () => !latest.current.disabled,
      onMoveShouldSetPanResponderCapture: () => !latest.current.disabled,
      onPanResponderTerminationRequest: () => false, // 拖动时别被外层 ScrollView 抢走
      onPanResponderGrant: (e) => {
        const usable = track.current.width - THUMB;
        if (usable <= 0) return;
        // 点在轨道上：直接跳过去，然后从这里开始拖
        const ratio = (e.nativeEvent.locationX - THUMB / 2) / usable;
        track.current.startRatio = ratio;
        emit(ratio);
      },
      onPanResponderMove: (_, g) => {
        const usable = track.current.width - THUMB;
        if (usable <= 0) return;
        emit(track.current.startRatio + g.dx / usable);
      },
    }),
  ).current;

  function emit(ratio: number) {
    const next = ratioToBudget(ratio);
    if (next !== latest.current.value) latest.current.onChange(next);
  }

  function onLayout(e: LayoutChangeEvent) {
    track.current.width = e.nativeEvent.layout.width;
    setWidth(e.nativeEvent.layout.width);
  }

  const ratio = budgetToRatio(value);
  const left = Math.max(0, (width - THUMB) * ratio);

  return (
    <View
      onLayout={onLayout}
      style={[styles.hitArea, disabled && styles.disabled]}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="总预算"
      accessibilityValue={{ text: formatYuan(value) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => {
        if (disabled) return;
        const step = e.nativeEvent.actionName === 'increment' ? NUDGE : -NUDGE;
        onChange(ratioToBudget(ratio + step));
      }}
      {...responder.panHandlers}
    >
      <View style={styles.track} pointerEvents="none">
        <View style={[styles.fill, { width: left + THUMB / 2 }]} />
      </View>
      <View style={[styles.thumb, { left }]} pointerEvents="none" />
    </View>
  );
}

const styles = StyleSheet.create({
  hitArea: { height: 44, justifyContent: 'center' },
  disabled: { opacity: 0.35 },
  track: {
    height: 6,
    marginHorizontal: THUMB / 2,
    borderRadius: radius.pill,
    backgroundColor: colors.border,
    overflow: 'hidden',
  },
  fill: { position: 'absolute', left: -THUMB / 2, top: 0, bottom: 0, backgroundColor: colors.primary },
  thumb: {
    position: 'absolute',
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    backgroundColor: colors.white,
    borderWidth: 2,
    borderColor: colors.primary,
    shadowColor: colors.ink,
    shadowOpacity: 0.15,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
});
