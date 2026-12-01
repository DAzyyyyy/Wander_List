// 偏好选择控件：问卷（onboarding）和 Profile 设置页共用，保证两边选项、交互一致。
// 全部是受控组件：value / onChange 由页面管理。
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, radius, space, typography, WLTag } from '@/core/design-system';
import type { LodgingPref, Pace } from '@/core/models';
import { DIET_OPTIONS, DIET_OTHER_PREFIX, INTEREST_OPTIONS, SPECIAL_INTEREST_OPTIONS, LODGING_OPTIONS, PACE_OPTIONS } from './options';
import { PaceCard } from './PaceCard';
import { Text, TextInput } from '@/core/i18n/native';

function toggle(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

/** 标题 + 浅底内容块。plain：内容自己就是卡片时不再套浅底，避免两层内边距 */
export function PrefSection({
  title,
  hint,
  plain,
  children,
}: {
  title: string;
  hint?: string;
  plain?: boolean;
  children: ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {hint ? <Text style={styles.sectionHint}>{hint}</Text> : null}
      </View>
      <View style={plain ? undefined : styles.sectionBody}>{children}</View>
    </View>
  );
}

export function PacePicker({ value, onChange }: { value: Pace; onChange: (v: Pace) => void }) {
  return (
    <View style={styles.paceList} accessibilityRole="radiogroup">
      {PACE_OPTIONS.map((o) => (
        <PaceCard key={o.value} option={o} selected={value === o.value} onPress={() => onChange(o.value)} />
      ))}
    </View>
  );
}

export function InterestPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const toggleParent = (parent: string) => {
    const group = SPECIAL_INTEREST_OPTIONS.find((g) => g.parent === parent);
    onChange(value.includes(parent) && group
      ? value.filter((v) => v !== parent && !group.options.some((o) => o.value === v))
      : toggle(value, parent));
  };
  return (
    <View style={{ gap: space.md }}>
      <View style={styles.tags}>
        {INTEREST_OPTIONS.map((o) => <WLTag key={o.value} label={o.label} selected={value.includes(o.value)} onPress={() => toggleParent(o.value)} />)}
      </View>
      {SPECIAL_INTEREST_OPTIONS.filter((g) => value.includes(g.parent)).map((g) => (
        <View key={g.parent} style={{ gap: space.sm }}>
          <Text style={styles.sectionHint}>{g.title} · 可多选</Text>
          <View style={styles.tags}>{g.options.map((o) => <WLTag key={o.value} label={o.label} selected={value.includes(o.value)} onPress={() => onChange(toggle(value, o.value))} />)}</View>
        </View>
      ))}
    </View>
  );
}

export function LodgingPicker({ value, onChange }: { value: LodgingPref; onChange: (v: LodgingPref) => void }) {
  return (
    <View style={styles.tags}>
      {LODGING_OPTIONS.map((o) => (
        <WLTag key={o.value} label={o.label} selected={value === o.value} onPress={() => onChange(o.value)} />
      ))}
    </View>
  );
}

/**
 * 饮食忌口。value 就是要存进 profiles.diet 的数组：
 * - 预设项存 value（no_spicy 等）
 * - 「其他过敏」的输入存成 "other:花生"，输入为空时不存
 * - 「无特殊忌口」与其他项互斥，存空数组
 * initialNoneSelected：进页面时「无特殊忌口」是否亮着（Profile 页里已经做过问卷且 diet 为空时传 true）
 */
export function DietPicker({
  value,
  onChange,
  initialNoneSelected = false,
}: {
  value: string[];
  onChange: (v: string[]) => void;
  initialNoneSelected?: boolean;
}) {
  const otherEntry = value.find((v) => v.startsWith(DIET_OTHER_PREFIX));
  const [noneSelected, setNoneSelected] = useState(initialNoneSelected && value.length === 0);
  const [otherOpen, setOtherOpen] = useState(!!otherEntry);
  const otherText = otherEntry ? otherEntry.slice(DIET_OTHER_PREFIX.length) : '';
  const presets = value.filter((v) => !v.startsWith(DIET_OTHER_PREFIX));

  function setOtherText(text: string) {
    const trimmed = text.trimStart();
    onChange(trimmed ? [...presets, `${DIET_OTHER_PREFIX}${trimmed}`] : presets);
  }

  function togglePreset(v: string) {
    setNoneSelected(false);
    onChange(toggle(value, v));
  }

  function toggleOther() {
    setNoneSelected(false);
    if (otherOpen) onChange(presets); // 收起时清掉已填的内容
    setOtherOpen(!otherOpen);
  }

  function toggleNone() {
    const next = !noneSelected;
    setNoneSelected(next);
    if (next) {
      setOtherOpen(false);
      onChange([]);
    }
  }

  return (
    <View style={styles.dietBody}>
      <View style={styles.tags}>
        {DIET_OPTIONS.map((o) => (
          <WLTag key={o.value} label={o.label} selected={value.includes(o.value)} onPress={() => togglePreset(o.value)} />
        ))}
        <WLTag label="其他过敏" selected={otherOpen} onPress={toggleOther} />
        <WLTag label="无特殊忌口" selected={noneSelected} onPress={toggleNone} />
      </View>
      {otherOpen ? (
        <TextInput
          style={styles.input}
          placeholder="比如：花生、芒果"
          placeholderTextColor={colors.inkTertiary}
          value={otherText}
          onChangeText={setOtherText}
          maxLength={50}
          returnKeyType="done"
          autoFocus={!otherEntry}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: space.sm },
  // 说明短就跟在标题后面；长了整段换到下一行，并在页面宽度内折行
  sectionHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space.sm, rowGap: space.xs },
  sectionTitle: { ...typography.heading, color: colors.ink },
  sectionHint: { ...typography.caption, color: colors.inkTertiary, flexShrink: 1 },
  sectionBody: { backgroundColor: colors.bgMuted, borderRadius: radius.lg, padding: space.md, gap: space.md },
  paceList: { gap: space.md },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  dietBody: { gap: space.md },
  input: {
    ...typography.body,
    color: colors.ink,
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: space.md,
    paddingVertical: 12,
  },
});
