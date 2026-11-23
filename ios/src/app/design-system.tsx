import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '@/core/i18n/native';
import {
  WLAmountRow,
  WLButton,
  WLCard,
  WLEmptyState,
  WLLoadingState,
  WLTag,
  colors,
  space,
  typography,
} from '@/core/design-system';

// 组件预览页：Task 0.4 的 WLCard / WLButton / WLTag / WLAmountRow + Task 1.5 的 WLEmptyState / WLLoadingState。
// 跑法：`npx expo start --web`（或 Expo Go 扫码），路由是 /design-system。
export default function DesignSystemPreview() {
  const [pace, setPace] = useState<'slow' | 'balanced' | 'packed'>('balanced');
  const [interests, setInterests] = useState<string[]>(['美食']);

  const toggleInterest = (tag: string) => {
    setInterests((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.pageTitle}>Core/DesignSystem 预览</Text>
      <Text style={styles.pageSubtitle}>全部 WL* 组件在这里过一遍，D 写页面前先来这里找现成的</Text>

      <Section title="WLButton">
        <View style={styles.row}>
          <WLButton label="主按钮" variant="primary" onPress={() => {}} />
          <WLButton label="次按钮" variant="secondary" onPress={() => {}} />
          <WLButton label="Ghost" variant="ghost" onPress={() => {}} />
        </View>
        <View style={styles.row}>
          <WLButton label="禁用态" variant="primary" disabled onPress={() => {}} />
        </View>
      </Section>

      <Section title="WLTag — 兴趣多选（Step 2）">
        <View style={styles.wrapRow}>
          {['自然', '历史', '美食', '购物', '艺术', '夜生活'].map((tag) => (
            <WLTag
              key={tag}
              label={tag}
              selected={interests.includes(tag)}
              onPress={() => toggleInterest(tag)}
            />
          ))}
        </View>
      </Section>

      <Section title="WLTag — 语义角标">
        <View style={styles.wrapRow}>
          <WLTag label="🎫 需提前购票" tone="danger" />
          <WLTag label="📅 需提前预定" tone="danger" />
          <WLTag label="已同步" tone="neutral" />
        </View>
      </Section>

      <Section title="WLAmountRow — 结算结果">
        <View style={styles.amountList}>
          <WLAmountRow label="Julia" amountCents={1200} direction="in" caption="应收" />
          <WLAmountRow label="小林" amountCents={2400} direction="out" caption="应付" />
          <WLAmountRow label="阿强" amountCents={1200} direction="in" caption="应收" />
        </View>
      </Section>

      <Section title="WLCard — 节奏选择（Step 1，selected 态）">
        <View style={styles.column}>
          {(
            [
              { key: 'slow', title: '🐢 慢慢逛', subtitle: '一天 2 个地方，睡到自然醒' },
              { key: 'balanced', title: '🚶 刚刚好', subtitle: '一天 3 个地方（默认选中）' },
              { key: 'packed', title: '🏃 特种兵', subtitle: '一天 4-5 个地方，早出晚归' },
            ] as const
          ).map((item) => (
            <WLCard
              key={item.key}
              title={item.title}
              subtitle={item.subtitle}
              selected={pace === item.key}
              onPress={() => setPace(item.key)}
            />
          ))}
        </View>
      </Section>

      <Section title="WLCard — 行程卡片（带封面图 + 红色角标）">
        <WLCard
          title="清水寺"
          subtitle="09:00–11:00 · 步行 8 分钟到下一站"
          coverImageUri="https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e?w=800"
          badgeLabel="🎫 需提前购票"
        />
      </Section>

      <Section title="WLEmptyState — 列表空态（带引导按钮）">
        <View style={styles.stateBox}>
          <WLEmptyState
            emoji="🧳"
            title="还没有进行中的行程"
            message="选国内或国外，几分钟排好一趟旅行"
            actionLabel="去建一个行程"
            onAction={() => {}}
          />
        </View>
      </Section>

      <Section title="WLEmptyState — 只有文案">
        <View style={styles.stateBox}>
          <WLEmptyState emoji="🧾" title="今天还没记账" message="花的第一笔是什么？" />
        </View>
      </Section>

      <Section title="WLLoadingState">
        <View style={styles.stateBox}>
          <WLLoadingState message="正在加载行程…" />
        </View>
        <View style={styles.stateBox}>
          <WLLoadingState />
        </View>
      </Section>
    </ScrollView>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  content: {
    padding: space.md,
    paddingBottom: space.xxl,
    gap: space.lg,
  },
  pageTitle: {
    fontSize: typography.title.fontSize,
    lineHeight: typography.title.lineHeight,
    fontWeight: '700',
    color: colors.ink,
  },
  pageSubtitle: {
    fontSize: typography.caption.fontSize,
    lineHeight: typography.caption.lineHeight,
    color: colors.inkSecondary,
    marginBottom: space.sm,
  },
  section: {
    gap: space.sm,
  },
  sectionTitle: {
    fontSize: typography.heading.fontSize,
    lineHeight: typography.heading.lineHeight,
    fontWeight: '600',
    color: colors.ink,
  },
  row: {
    flexDirection: 'row',
    gap: space.sm,
    flexWrap: 'wrap',
  },
  wrapRow: {
    flexDirection: 'row',
    gap: space.sm,
    flexWrap: 'wrap',
  },
  column: {
    gap: space.sm,
  },
  stateBox: {
    backgroundColor: colors.bgMuted,
    borderRadius: 16,
  },
  amountList: {
    backgroundColor: colors.bgMuted,
    borderRadius: 16,
    paddingHorizontal: space.md,
  },
});
