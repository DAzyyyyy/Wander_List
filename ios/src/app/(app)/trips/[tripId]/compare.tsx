import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Platform, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Linking from 'expo-linking';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  colors, radius, space, typography, WLButton, WLCard, WLEmptyState, WLLoadingState, WLTag,
} from '@/core/design-system';
import { ApiError } from '@/core/network/apiClient';
import { supabase } from '@/core/supabase/client';
import {
  searchFlights, searchHotels, updateTripBaseHotel, type FlightQuote, type HotelQuote,
} from '@/features/price-compare/api';
import {
  bestValueHotelIndex, cheapestPricedIndex, destinationIata, priceLabel, providerLabel,
} from '@/features/price-compare/format';
import { normalizeAirportCode, validAirportCode } from '@/features/price-compare/airport';
import {
  getSavedDepartureAirport, saveDepartureAirport,
} from '@/features/price-compare/departureAirportStorage';
import { openQuoteLink, type QuoteLink } from '@/features/price-compare/openQuoteLink';
import { hotelBasePayload } from '@/features/price-compare/selection';
import { PageHeader } from '@/features/profile/PageHeader';
import { startGeneration } from '@/features/trips/generate';

type CompareTab = 'flight' | 'train' | 'hotel';
type TripSearch = {
  title: string;
  destination_city: string;
  start_date: string;
  end_date: string;
  party_size: number;
  lodging_pref: string | null;
};

const tabs: { value: CompareTab; label: string }[] = [
  { value: 'flight', label: '✈️ 机票' },
  { value: 'train', label: '🚄 火车' },
  { value: 'hotel', label: '🏨 酒店' },
];

export default function CompareScreen() {
  const router = useRouter();
  const { tripId, tab: initialTab } = useLocalSearchParams<{ tripId: string; tab?: string }>();
  const [tab, setTab] = useState<CompareTab>(initialTab === 'hotel' ? 'hotel' : initialTab === 'train' ? 'train' : 'flight');
  const [trip, setTrip] = useState<TripSearch | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [flights, setFlights] = useState<FlightQuote[]>([]);
  const [hotels, setHotels] = useState<HotelQuote[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openingLink, setOpeningLink] = useState<string | null>(null);
  const [selectingHotel, setSelectingHotel] = useState<string | null>(null);
  const [originHydrated, setOriginHydrated] = useState(false);

  useEffect(() => {
    let active = true;
    getSavedDepartureAirport()
      .then((airport) => {
        if (active && airport) setFrom((current) => current || airport);
      })
      .catch(() => undefined)
      .finally(() => { if (active) setOriginHydrated(true); });
    return () => { active = false; };
  }, []);

  const loadTrip = useCallback(async () => {
    const result = await supabase.from('trips')
      .select('title,destination_city,start_date,end_date,party_size,lodging_pref')
      .eq('id', tripId).single();
    if (result.error) throw result.error;
    const next = result.data as TripSearch;
    setTrip(next);
    setTo((current) => current || destinationIata(next.destination_city));
    return next;
  }, [tripId]);

  const runSearch = useCallback(async (activeTab: CompareTab, refresh = false) => {
    if (activeTab === 'train') {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    refresh ? setRefreshing(true) : setLoading(true);
    setError(null);
    try {
      const currentTrip = trip ?? await loadTrip();
      if (activeTab === 'flight') {
        const destination = to || destinationIata(currentTrip.destination_city);
        if (!validAirportCode(from) || !validAirportCode(destination)) {
          setFlights([]);
          setError('请输入三位机场代码，例如 PVG、NRT');
          return;
        }
        await saveDepartureAirport(from);
        setFlights(await searchFlights({
          from, to: destination, date: currentTrip.start_date, pax: currentTrip.party_size,
        }));
      } else {
        setHotels(await searchHotels({
          city: currentTrip.destination_city,
          checkin: currentTrip.start_date,
          checkout: currentTrip.end_date,
          pax: currentTrip.party_size,
          pref: currentTrip.lodging_pref ?? 'any',
        }));
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.userMessage : '比价结果加载失败，请稍后重试');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [from, loadTrip, to, trip]);

  // Search when entering the screen or switching product types. Airport edits wait for
  // the explicit button so typing a three-letter code does not fire three requests.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (tab === 'flight' && !originHydrated) return;
    if (tab === 'flight' && !validAirportCode(from)) {
      setLoading(false);
      setError(null);
      void loadTrip().catch(() => setError('行程信息加载失败，请稍后重试'));
      return;
    }
    void runSearch(tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, tripId, originHydrated]);

  const cheapestFlight = useMemo(() => cheapestPricedIndex(flights), [flights]);
  const cheapestHotel = useMemo(() => cheapestPricedIndex(hotels), [hotels]);
  const bestHotel = useMemo(() => bestValueHotelIndex(hotels), [hotels]);

  function selectTab(next: CompareTab) {
    setTab(next);
    setError(null);
  }

  async function openBooking(quote: QuoteLink) {
    const key = `${quote.deep_link}|${quote.web_fallback}`;
    setOpeningLink(key);
    try {
      await openQuoteLink(quote, Linking, Platform.OS);
    } catch {
      Alert.alert('暂时无法打开', '第三方预订页面无法打开，请稍后重试');
    } finally {
      setOpeningLink(null);
    }
  }

  async function regenerateForHotel() {
    try {
      const run = await startGeneration(tripId, true);
      router.push({ pathname: '/trips/[tripId]/generating', params: { tripId, runId: run.run_id } });
    } catch (e) {
      Alert.alert('住宿已更新', e instanceof ApiError ? e.userMessage : '重新规划启动失败，请稍后重试');
    }
  }

  async function selectBaseHotel(quote: HotelQuote) {
    const hotel = hotelBasePayload(quote);
    if (!hotel) return;
    const key = `${quote.provider}-${quote.title}`;
    setSelectingHotel(key);
    try {
      await updateTripBaseHotel(tripId, hotel);
      Alert.alert('住宿已更新', '要按新住宿重新规划路线吗？', [
        { text: '稍后', style: 'cancel' },
        { text: '重新规划', onPress: () => { void regenerateForHotel(); } },
      ]);
    } catch (e) {
      Alert.alert('保存失败', e instanceof ApiError ? e.userMessage : '暂时无法更新住宿，请稍后重试');
    } finally {
      setSelectingHotel(null);
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <PageHeader title="比价" />
      <ScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => runSearch(tab, true)} />}
      >
        <View style={styles.notice}>
          <Text style={styles.noticeText}>ⓘ 价格由第三方提供，以对方页面显示为准</Text>
        </View>

        <View style={styles.tabs} accessibilityRole="tablist">
          {tabs.map((item) => (
            <WLTag
              key={item.value}
              label={item.label}
              selected={tab === item.value}
              onPress={() => selectTab(item.value)}
            />
          ))}
        </View>

        {tab === 'flight' ? (
          <WLCard>
            <Text style={styles.filterTitle}>{trip?.destination_city ?? '目的地'} · {trip?.start_date ?? ''}</Text>
            <View style={styles.airports}>
              <View style={styles.airportField}>
                <Text style={styles.fieldLabel}>出发机场（自动记住）</Text>
                <TextInput
                  value={from}
                  onChangeText={(value) => setFrom(normalizeAirportCode(value))}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  maxLength={3}
                  placeholder="例如 PVG"
                  style={styles.input}
                />
              </View>
              <Text style={styles.arrow}>→</Text>
              <View style={styles.airportField}>
                <Text style={styles.fieldLabel}>到达机场</Text>
                <TextInput
                  value={to}
                  onChangeText={(value) => setTo(value.replace(/[^a-z]/gi, '').toUpperCase().slice(0, 3))}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  maxLength={3}
                  placeholder="NRT"
                  style={styles.input}
                />
              </View>
            </View>
            <WLButton label="重新查价" variant="secondary" onPress={() => runSearch('flight')} style={styles.searchButton} />
          </WLCard>
        ) : null}

        {loading ? <WLLoadingState message="正在比较第三方价格…" /> : null}
        {!loading && error ? <WLEmptyState emoji="📡" title="暂时查不到" message={error} actionLabel="重试" onAction={() => runSearch(tab)} /> : null}

        {!loading && !error && tab === 'flight' ? (
          flights.length ? flights.map((quote, index) => (
            <FlightCard
              key={`${quote.provider}-${quote.carrier}-${quote.depart}-${index}`}
              quote={quote}
              cheapest={index === cheapestFlight}
              opening={openingLink === `${quote.deep_link}|${quote.web_fallback}`}
              onOpen={() => openBooking(quote)}
            />
          )) : <WLEmptyState emoji="✈️" title="没有找到机票选项" message="换个机场代码再试试" />
        ) : null}

        {!loading && !error && tab === 'hotel' ? (
          hotels.length ? hotels.map((quote, index) => (
            <HotelCard
              key={`${quote.provider}-${quote.title}-${index}`}
              quote={quote}
              cheapest={index === cheapestHotel}
              bestValue={index === bestHotel}
              opening={openingLink === `${quote.deep_link}|${quote.web_fallback}`}
              selecting={selectingHotel === `${quote.provider}-${quote.title}`}
              onOpen={() => openBooking(quote)}
              onSelect={() => selectBaseHotel(quote)}
            />
          )) : <WLEmptyState emoji="🏨" title="没有找到酒店选项" message="稍后再来看看" />
        ) : null}

        {tab === 'train' ? (
          <WLEmptyState emoji="🚄" title="火车比价即将上线" message="当前后端还没有火车报价接口" />
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function FlightCard({ quote, cheapest, opening, onOpen }: {
  quote: FlightQuote; cheapest: boolean; opening: boolean; onOpen: () => void;
}) {
  const provider = providerLabel(quote.provider);
  const fallback = quote.price_cents === null;
  return (
    <WLCard>
      <View style={styles.cardHeader}>
        <View style={styles.grow}>
          <Text style={styles.provider}>{provider}</Text>
          <Text style={styles.detail}>
            {quote.carrier || '搜索页'} · {quote.depart && quote.arrive ? `${quote.depart}–${quote.arrive}` : '时间以供应商为准'}
          </Text>
          <Text style={styles.detail}>{quote.stops === 0 ? '直飞' : quote.stops ? `经停 ${quote.stops} 次` : '航班详情待查询'}</Text>
        </View>
        <View style={styles.priceBlock}>
          {cheapest ? <WLTag label="最便宜" tone="primary" /> : null}
          <Text style={[styles.price, fallback && styles.pendingPrice]}>{priceLabel(quote.price_cents, quote.currency)}</Text>
        </View>
      </View>
      <WLButton
        label={opening ? '正在打开…' : fallback ? `去${provider}查价` : `去${provider}预订`}
        disabled={opening}
        onPress={onOpen}
      />
    </WLCard>
  );
}

function HotelCard({ quote, cheapest, bestValue, opening, selecting, onOpen, onSelect }: {
  quote: HotelQuote;
  cheapest: boolean;
  bestValue: boolean;
  opening: boolean;
  selecting: boolean;
  onOpen: () => void;
  onSelect: () => void;
}) {
  const provider = providerLabel(quote.provider);
  const fallback = quote.price_cents === null;
  return (
    <WLCard>
      <View style={styles.cardHeader}>
        <View style={styles.grow}>
          <Text style={styles.hotelTitle}>{quote.title}</Text>
          <Text style={styles.detail}>{provider}{quote.rating !== null ? ` · ${quote.rating.toFixed(1)} 分` : ''}</Text>
          {quote.distance_to_center_m !== null ? <Text style={styles.detail}>距中心约 {distanceLabel(quote.distance_to_center_m)}</Text> : null}
          <View style={styles.badges}>
            {cheapest ? <WLTag label="最便宜" tone="primary" /> : null}
            {bestValue ? <WLTag label="性价比最高" tone="neutral" /> : null}
          </View>
        </View>
        <Text style={[styles.price, fallback && styles.pendingPrice]}>{priceLabel(quote.price_cents, quote.currency)}</Text>
      </View>
      <View style={styles.hotelActions}>
        {quote.lat !== null && quote.lng !== null ? (
          <WLButton
            label={selecting ? '正在保存…' : '选为住宿'}
            variant="secondary"
            disabled={selecting || opening}
            onPress={onSelect}
            style={styles.actionButton}
          />
        ) : null}
        <WLButton
          label={opening ? '正在打开…' : fallback ? `去${provider}查价` : `去${provider}预订`}
          disabled={opening || selecting}
          onPress={onOpen}
          style={styles.actionButton}
        />
      </View>
      {quote.lat === null || quote.lng === null ? <Text style={styles.coordinateHint}>请先到供应商页面选择具体酒店</Text> : null}
    </WLCard>
  );
}

function distanceLabel(meters: number): string {
  return meters < 1000 ? `${meters} 米` : `${(meters / 1000).toFixed(1)} 公里`;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bgMuted },
  container: { padding: space.lg, paddingBottom: space.xxl, gap: space.md },
  notice: { backgroundColor: colors.surface, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.warning, padding: space.md },
  noticeText: { ...typography.caption, color: colors.warning },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  filterTitle: { ...typography.body, fontWeight: '600', color: colors.ink, marginBottom: space.md },
  airports: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm },
  airportField: { flex: 1 },
  fieldLabel: { ...typography.caption, color: colors.inkSecondary, marginBottom: space.xs },
  input: { ...typography.heading, color: colors.ink, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, padding: space.sm, textAlign: 'center' },
  arrow: { ...typography.heading, color: colors.inkSecondary, paddingBottom: space.sm },
  searchButton: { marginTop: space.md },
  cardHeader: { flexDirection: 'row', gap: space.md, marginBottom: space.md },
  grow: { flex: 1, gap: space.xs },
  provider: { ...typography.heading, color: colors.ink },
  hotelTitle: { ...typography.heading, color: colors.ink },
  detail: { ...typography.caption, color: colors.inkSecondary },
  priceBlock: { alignItems: 'flex-end', gap: space.sm },
  price: { fontSize: 24, lineHeight: 30, fontVariant: ['tabular-nums'], color: colors.ink, fontWeight: '700' },
  pendingPrice: { ...typography.body, color: colors.inkSecondary, fontWeight: '600' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginTop: space.xs },
  hotelActions: { flexDirection: 'row', gap: space.sm },
  actionButton: { flex: 1 },
  coordinateHint: { ...typography.caption, color: colors.inkSecondary, marginTop: space.sm, textAlign: 'center' },
});
