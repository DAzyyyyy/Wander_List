// Home（screens.md 第 3 节）：问候语 + 国内 / 国外入口 + 进行中的行程。
import Ionicons from '@expo/vector-icons/Ionicons';
import { Link, useRouter, type Href } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  colors,
  radius,
  space,
  typography,
  WLButton,
  WLCard,
  WLEmptyState,
  WLLoadingState,
  WLTag,
} from '@/core/design-system';
import type { Market } from '@/core/models';
import { useAuth } from '@/features/auth/AuthProvider';
import { tripStatusLabel, tripSubtitle } from '@/features/home/formatTrip';
import { displayNameOf, greetingFor } from '@/features/home/greeting';
import { MarketEntryCard } from '@/features/home/MarketEntryCard';
import { useActiveTrips } from '@/features/home/useActiveTrips';

export default function HomeScreen() {
  const router = useRouter();
  const { session, profile } = useAuth();
  const { trips, loading, refreshing, error, refresh } = useActiveTrips();

  const name = displayNameOf(profile, session?.user.email);
  const greeting = greetingFor(new Date().getHours());

  const startTrip = (market: Market) => router.push({ pathname: '/trips/new', params: { market } });

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}
      >
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.greeting} numberOfLines={2}>
              {greeting}
              {name ? `，${name}` : ''}
            </Text>
            <Text style={styles.question}>最近要去哪儿？</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="个人资料"
            onPress={() => router.push('/profile')}
            style={({ pressed }) => [styles.profileButton, pressed && styles.pressed]}
          >
            <Ionicons name="person" size={22} color={colors.white} />
          </Pressable>
        </View>

        <View style={styles.entries}>
          <MarketEntryCard emoji="🏯" title="国内" caption="高铁、自驾、周末游" onPress={() => startTrip('domestic')} />
          <MarketEntryCard emoji="✈️" title="国外" caption="机票、签证、跨时区" onPress={() => startTrip('overseas')} />
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>进行中的行程</Text>
          {loading ? (
            <WLLoadingState message="正在加载行程…" />
          ) : error ? (
            <WLEmptyState emoji="📡" title={error} actionLabel="重试" onAction={refresh} />
          ) : trips.length === 0 ? (
            <WLEmptyState
              emoji="🧳"
              title="还没有进行中的行程"
              message="选上面的国内或国外，几分钟排好一趟旅行"
            />
          ) : (
            <View style={styles.tripList}>
              {trips.map((trip) => (
                <WLCard key={trip.id}>
                  <View style={styles.tripHeader}>
                    <Text style={styles.tripTitle} numberOfLines={1}>
                      {trip.title}
                    </Text>
                    <WLTag label={tripStatusLabel(trip.status)} tone={trip.status === 'ongoing' ? 'primary' : 'neutral'} />
                  </View>
                  <Text style={styles.tripSubtitle}>{tripSubtitle(trip)}</Text>
                  <View style={styles.tripActions}>
                    <WLButton
                      label="查看行程"
                      variant="secondary"
                      onPress={() => router.push(`/trips/${trip.id}/itinerary` as Href)}
                      style={styles.tripAction}
                    />
                    <WLButton
                      label="机票 / 酒店"
                      onPress={() => router.push(`/trips/${trip.id}/compare` as Href)}
                      style={styles.tripAction}
                    />
                  </View>
                </WLCard>
              ))}
            </View>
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
            <Link href={'/trips/join' as Href} style={styles.devLink}>
              使用邀请码加入行程 →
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
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, paddingTop: space.sm },
  headerText: { flex: 1, gap: space.xs },
  profileButton: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.7 },
  greeting: { ...typography.title, color: colors.ink },
  question: { ...typography.body, color: colors.inkSecondary },
  entries: { flexDirection: 'row', gap: space.md },
  section: { gap: space.md },
  sectionTitle: { ...typography.heading, color: colors.ink },
  tripList: { gap: space.md },
  tripHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  tripTitle: { ...typography.heading, color: colors.ink, flex: 1 },
  tripSubtitle: { ...typography.caption, color: colors.inkSecondary, marginTop: space.xs },
  tripActions: { flexDirection: 'row', gap: space.sm, marginTop: space.md },
  tripAction: { flex: 1 },
  devLinks: { gap: space.sm, paddingTop: space.md, borderTopWidth: 1, borderTopColor: colors.border },
  devTitle: { ...typography.caption, color: colors.inkTertiary },
  devLink: { ...typography.body, color: colors.primary },
});
