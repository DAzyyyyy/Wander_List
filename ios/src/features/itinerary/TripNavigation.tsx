import type { ReactNode } from 'react';
import { useRouter, type Href } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { colors, radius, space, typography } from '@/core/design-system';
import { useI18n } from '@/core/i18n';
import { Text } from '@/core/i18n/native';
import { FeedbackPressable } from '@/core/interaction/FeedbackPressable';

export type TripTab = 'itinerary' | 'budget' | 'map' | 'rankings' | 'compare' | 'ledger';
export function TripNavigation({ tripId, active, itineraryMenu, onSelect }: { tripId: string; active: TripTab; itineraryMenu?: ReactNode; onSelect?: (tab: TripTab) => void }) {
  const router = useRouter();
  const { language } = useI18n();
  const tabs: { id: TripTab; zh: string; en: string; path: string }[] = [
    { id: 'itinerary', zh: '行程', en: 'Itinerary', path: 'itinerary' },
    { id: 'budget', zh: '预算预览', en: 'Budget', path: 'preview?from=itinerary' },
    { id: 'map', zh: '查看地图', en: 'Map', path: 'map' },
    { id: 'rankings', zh: '景点餐厅榜单', en: 'Places & food', path: 'rankings' },
    { id: 'compare', zh: '机票酒店比价', en: 'Flights & hotels', path: 'compare' },
    { id: 'ledger', zh: '账本', en: 'Expenses', path: 'expenses' },
  ];
  return <View style={styles.bar}><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
    {tabs.map((tab) => <View key={tab.id} style={styles.group}><FeedbackPressable accessibilityRole="tab" selected={active === tab.id} onPress={() => { if (active !== tab.id) { if (onSelect) onSelect(tab.id); else router.push(`/trips/${tripId}/${tab.path}` as Href); } }} contentStyle={[styles.tab, active === tab.id && styles.selected]}><Text style={[styles.label, active === tab.id && styles.selectedLabel]}>{language === 'zh' ? tab.zh : tab.en}</Text></FeedbackPressable>
      {tab.id === 'itinerary' && itineraryMenu && <View style={styles.menu}>{itineraryMenu}</View>}
    </View>)}
  </ScrollView></View>;
}
const styles = StyleSheet.create({ bar: { backgroundColor: colors.bg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }, row: { paddingHorizontal: space.md, paddingVertical: space.xs, gap: space.xs }, group: { flexDirection: 'row', alignItems: 'center' }, tab: { paddingHorizontal: space.md, minHeight: 66, minWidth: 88, alignItems: 'center', backgroundColor: colors.bgMuted, justifyContent: 'center', borderRadius: radius.md }, selected: { backgroundColor: colors.primary }, label: { ...typography.body, color: colors.inkSecondary, fontWeight: '700' }, selectedLabel: { color: colors.white }, menu: { paddingHorizontal: space.xs, minHeight: 66, justifyContent: 'center' } });
