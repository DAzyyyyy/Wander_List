// Home（screens.md 第 3 节）：问候语 + 国内 / 国外入口 + 进行中的行程。
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  Link,
  useRouter,
  type Href } from 'expo-router';
import { useState } from 'react';
import { COMMUNITY_TRIPS, type CommunityTrip } from '@/features/community/recommendations';
import { triggerFeedback } from '@/core/interaction/pressFeedback';
import { Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  colors,
  radius,
  space,
  typography,
  WLEmptyState,
  WLLoadingState,
} from '@/core/design-system';
import type { Market } from '@/core/models';
import { useAuth } from '@/features/auth/AuthProvider';
import { displayNameOf, greetingFor } from '@/features/home/greeting';
import { BrandMark } from '@/features/brand/BrandMark';
import { HomeTripCard } from '@/features/home/HomeTripCard';
import { HeroInkBackdrop } from '@/features/home/InkBackdrop';
import { MarketEntryCard } from '@/features/home/MarketEntryCard';
import { useLatestTrip } from '@/features/home/useLatestTrip';
import { Text } from '@/core/i18n/native';
import { useI18n } from '@/core/i18n';

export default function HomeScreen() {
  const router = useRouter();
  const { t, language } = useI18n();
  const [surprise, setSurprise] = useState<CommunityTrip | null>(null);
  const { session, profile } = useAuth();
  const { trip, photo, loading, refreshing, error, refresh } = useLatestTrip();

  const name = displayNameOf(profile, session?.user.email);
  const greeting = greetingFor(new Date().getHours());

  const startTrip = (market: Market) => router.push({ pathname: '/trips/new', params: { market } });

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}
      >
        <View style={styles.topBar}>
          <View style={styles.brand}>
            <BrandMark size={34} />
            <Text style={styles.brandText}>WanderList</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="个人资料"
            onPress={() => router.push('/profile')}
            style={({ pressed }) => [styles.profileButton, pressed && styles.pressed]}
          >
            {profile?.avatar_url ? (
              <Image source={{ uri: profile.avatar_url }} style={styles.profileImage} />
            ) : (
              <Ionicons name="person" size={20} color={colors.primary} />
            )}
          </Pressable>
        </View>

        <View style={styles.hero}>
          <HeroInkBackdrop />
          <Text style={styles.greeting} numberOfLines={2}>
            {greeting}
            {name ? `，${name}` : ''}
          </Text>
          <Text style={styles.question}>下一站，想去哪里？</Text>
          <View style={styles.heroAccent} />
        </View>

        <View style={styles.entries}>
          <MarketEntryCard emoji="🏯" title="国内" caption="高铁、自驾、周末游" onPress={() => startTrip('domestic')} />
          <MarketEntryCard emoji="✈️" title="国外" tone="sand" caption="机票、签证、跨时区" onPress={() => startTrip('overseas')} />
        </View>

        <View style={styles.inspiration}>
          <Pressable accessibilityRole="button" onPress={() => { triggerFeedback('selection'); setSurprise((previous) => { const choices = COMMUNITY_TRIPS.filter((item) => item.id !== previous?.id); return choices[Math.floor(Math.random() * choices.length)]; }); }}>
            <Text style={styles.inspirationTitle}>{language === 'zh' ? '🎲 不知道去哪？抽个旅行灵感' : '🎲 Need inspiration? Surprise me'}</Text>
          </Pressable>
          {surprise && <Pressable accessibilityRole="button" onPress={() => router.push(`/community/${surprise.id}` as Href)}><Text style={styles.inspirationCopy}>{language === 'zh' ? surprise.cityZh : surprise.cityEn} · {language === 'zh' ? surprise.summaryZh : surprise.summaryEn} →</Text></Pressable>}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('使用邀请码加入行程')}
          onPress={() => router.push('/trips/join' as Href)}
          style={({ pressed }) => [styles.joinRow, pressed && styles.pressed]}
        >
          <Ionicons name="qr-code-outline" size={18} color={colors.primary} />
          <Text style={styles.joinText}>有邀请码？加入同行人的行程</Text>
          <Ionicons name="chevron-forward" size={16} color={colors.inkTertiary} />
        </Pressable>

        <View style={styles.section}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="查看全部行程"
            onPress={() => router.navigate('/trips' as Href)}
            style={styles.sectionHeader}
          >
            <Text style={styles.sectionTitle}>进行中的行程</Text>
            <Ionicons name="chevron-forward" size={20} color={colors.inkTertiary} />
          </Pressable>
          {loading ? (
            <WLLoadingState message="正在加载行程…" />
          ) : error ? (
            <WLEmptyState emoji="📡" title={error} actionLabel="重试" onAction={refresh} />
          ) : !trip ? (
            <WLEmptyState
              emoji="🧳"
              title="还没有进行中的行程"
              message="选上面的国内或国外，几分钟排好一趟旅行"
            />
          ) : (
            <HomeTripCard trip={trip} photo={photo} />
          )}
        </View>

        {__DEV__ ? (
          <View style={styles.devLinks}>
            <Text style={styles.devTitle}>开发入口（只在开发版显示）</Text>
            <Link href="/design-system" style={styles.devLink}>
              组件预览 →
            </Link>
            <Link href="/dev-check" style={styles.devLink}>
              Task 1.1 连通性自检 →
            </Link>
            <Link href={'/expense-dev-check' as Href} style={styles.devLink}>
              D · Phase 1 通知与转账复制自检 →
            </Link>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.md, gap: space.lg, paddingBottom: space.xl },
  inspiration: { padding: space.md, borderRadius: radius.lg, backgroundColor: colors.dangerSoft, gap: space.sm },
  inspirationTitle: { ...typography.body, color: colors.ink, fontWeight: '700' },
  inspirationCopy: { ...typography.body, color: colors.primary },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  brandText: { ...typography.heading, color: colors.ink },
  profileButton: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  profileImage: { width: '100%', height: '100%' },
  pressed: { opacity: 0.7 },
  hero: {
    overflow: 'hidden',
    borderRadius: radius.lg,
    backgroundColor: '#4E7182',
    paddingHorizontal: space.lg,
    paddingVertical: space.xl,
    gap: space.sm,
  },
  greeting: { ...typography.title, color: colors.white },
  question: { ...typography.body, color: colors.white, opacity: 0.9 },
  heroAccent: { width: 44, height: 3, borderRadius: 2, backgroundColor: colors.danger },
  entries: { flexDirection: 'row', gap: space.md },
  joinRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingVertical: space.xs },
  joinText: { ...typography.body, color: colors.primary, fontWeight: '600', flex: 1 },
  section: { gap: space.md },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { ...typography.heading, color: colors.ink },
  devLinks: { gap: space.sm, paddingTop: space.md, borderTopWidth: 1, borderTopColor: colors.border },
  devTitle: { ...typography.caption, color: colors.inkTertiary },
  devLink: { ...typography.body, color: colors.primary },
});
