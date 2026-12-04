import { TripNavigation } from '@/features/itinerary/TripNavigation';
import {
  useCallback,
  useEffect,
  useMemo,
  useState } from 'react';
import { Platform, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Linking from 'expo-linking';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  colors, radius, space, typography, WLButton, WLCard, WLEmptyState, WLLoadingState, WLTag,
} from '@/core/design-system';
import { ApiError } from '@/core/network/apiClient';
import { supabase } from '@/core/supabase/client';
import {
  searchFlights, searchHotels, updateTripBaseHotel, updateTripLodgingBudget, updateTripTransport,
  type FlightQuote, type HotelQuote,
} from '@/features/price-compare/api';
import {
  bestValueHotelIndex, cheapestPricedIndex, destinationIata, priceLabel, providerLabel,
} from '@/features/price-compare/format';
import { validAirportCode } from '@/features/price-compare/airport';
import {
  getSavedDepartureAirport, saveDepartureAirport,
} from '@/features/price-compare/departureAirportStorage';
import { AirportSearchField } from '@/features/price-compare/AirportSearchField';
import { openQuoteLink, type QuoteLink } from '@/features/price-compare/openQuoteLink';
import { hotelBasePayload } from '@/features/price-compare/selection';
import { PageHeader } from '@/features/profile/PageHeader';
import { startGeneration } from '@/features/trips/generate';
import { Alert, Text, TextInput } from '@/core/i18n/native';

type CompareTab = 'flight' | 'train' | 'hotel';
type TripSearch = {
  title: string;
  destination_city: string;
  start_date: string;
  end_date: string;
  party_size: number;
  lodging_pref: string | null;
  market: 'domestic' | 'overseas';
  transport_mode: 'flight' | 'train' | 'other' | null;
  departure_place: string | null;
  arrival_place: string | null;
  intercity_transport_cents: number | null;
  intercity_transport_source: 'manual' | 'travelpayouts' | null;
  lodging_budget_cents: number | null;
  lodging_budget_source: 'manual' | null;
};

const tabs: { value: CompareTab; label: string }[] = [
  { value: 'flight', label: '✈️ 机票' },
  { value: 'train', label: '🚄 火车' },
  { value: 'hotel', label: '🏨 酒店' },
];

export default function CompareScreen({ embedded = false }: { embedded?: boolean } = {}) {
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
  const [trainFrom, setTrainFrom] = useState('');
  const [trainTo, setTrainTo] = useState('');
  const [trainBudgetYuan, setTrainBudgetYuan] = useState('');
  const [savingTrain, setSavingTrain] = useState(false);
  const [flightBudgetYuan, setFlightBudgetYuan] = useState('');
  const [savingFlight, setSavingFlight] = useState(false);
  const [savingFlightQuote, setSavingFlightQuote] = useState<string | null>(null);
  const [lodgingBudgetYuan, setLodgingBudgetYuan] = useState('');
  const [savingLodging, setSavingLodging] = useState(false);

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
      .select('title,destination_city,start_date,end_date,party_size,lodging_pref,market,transport_mode,departure_place,arrival_place,intercity_transport_cents,intercity_transport_source,lodging_budget_cents,lodging_budget_source')
      .eq('id', tripId).single();
    if (result.error) throw result.error;
    const next = result.data as TripSearch;
    setTrip(next);
    setTo((current) => current || destinationIata(next.destination_city));
    setTrainFrom((current) => current || next.departure_place || '');
    setTrainTo((current) => current || next.arrival_place || next.destination_city);
    setTrainBudgetYuan((current) => current || (
      next.transport_mode === 'train' && next.intercity_transport_cents
        ? String(Math.round(next.intercity_transport_cents / next.party_size / 100))
        : ''
    ));
    setFlightBudgetYuan((current) => current || (
      next.transport_mode === 'flight' && next.intercity_transport_cents
        ? String(Math.round(next.intercity_transport_cents / next.party_size / 100))
        : ''
    ));
    setLodgingBudgetYuan((current) => current || (
      next.lodging_budget_cents ? String(Math.round(next.lodging_budget_cents / 100)) : ''
    ));
    return next;
  }, [tripId]);

  const runSearch = useCallback(async (activeTab: CompareTab, refresh = false) => {
    if (activeTab === 'train') {
      refresh ? setRefreshing(true) : setLoading(true);
      setError(null);
      try {
        if (!trip) await loadTrip();
      } catch {
        setError('行程信息加载失败，请稍后重试');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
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
          from,
          to: destination,
          date: currentTrip.start_date,
          return_date: currentTrip.end_date,
          pax: currentTrip.party_size,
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

  async function open12306() {
    try {
      await Linking.openURL('https://www.12306.cn/index/');
    } catch {
      Alert.alert('暂时无法打开', '请手动打开铁路12306 App 或官网查询');
    }
  }

  async function saveTrainEstimate() {
    const perPersonYuan = Number(trainBudgetYuan);
    if (!trainFrom.trim() || !trainTo.trim()) {
      Alert.alert('请补充车站', '请输入出发站和到达站');
      return;
    }
    if (!Number.isFinite(perPersonYuan) || perPersonYuan <= 0 || !trip) {
      Alert.alert('请输入有效金额', '请填写你在铁路12306看到的每人往返总价');
      return;
    }
    setSavingTrain(true);
    try {
      await updateTripTransport(tripId, {
        transport_mode: 'train',
        departure_place: trainFrom.trim(),
        arrival_place: trainTo.trim(),
        intercity_transport_cents: Math.round(perPersonYuan * 100) * trip.party_size,
        intercity_transport_source: 'manual',
      });
      Alert.alert('已计入交通预算', `共 ${trip.party_size} 人，合计约 ¥${Math.round(perPersonYuan * trip.party_size).toLocaleString('zh-CN')}`);
    } catch (e) {
      Alert.alert('保存失败', e instanceof ApiError ? e.userMessage : '暂时无法保存火车预算');
    } finally {
      setSavingTrain(false);
    }
  }

  async function saveFlightEstimate() {
    const perPersonYuan = Number(flightBudgetYuan);
    if (!validAirportCode(from) || !validAirportCode(to)) {
      Alert.alert('请先选择机场', '出发和到达机场都需要选择三位机场代码');
      return;
    }
    if (!Number.isFinite(perPersonYuan) || perPersonYuan <= 0 || !trip) {
      Alert.alert('请输入有效金额', '请填写你在第三方页面看到的每人往返总价');
      return;
    }
    setSavingFlight(true);
    try {
      await updateTripTransport(tripId, {
        transport_mode: 'flight',
        departure_place: from,
        arrival_place: to,
        intercity_transport_cents: Math.round(perPersonYuan * 100) * trip.party_size,
        intercity_transport_source: 'manual',
      });
      Alert.alert('已计入交通预算', `来源：手动输入 · ${trip.party_size} 人合计约 ¥${Math.round(perPersonYuan * trip.party_size).toLocaleString('zh-CN')}`);
    } catch (e) {
      Alert.alert('保存失败', e instanceof ApiError ? e.userMessage : '暂时无法保存机票预算');
    } finally {
      setSavingFlight(false);
    }
  }

  async function useFlightQuote(quote: FlightQuote) {
    if (quote.price_cents === null || !trip) return;
    const key = `${quote.provider}-${quote.carrier}-${quote.depart}`;
    setSavingFlightQuote(key);
    try {
      await updateTripTransport(tripId, {
        transport_mode: 'flight',
        departure_place: from,
        arrival_place: to,
        intercity_transport_cents: quote.price_cents * trip.party_size,
        intercity_transport_source: 'travelpayouts',
      });
      setFlightBudgetYuan(String(Math.round(quote.price_cents / 100)));
      Alert.alert('已采用缓存参考价', `来源：Travelpayouts · ${trip.party_size} 人合计约 ¥${Math.round(quote.price_cents * trip.party_size / 100).toLocaleString('zh-CN')}`);
    } catch (e) {
      Alert.alert('保存失败', e instanceof ApiError ? e.userMessage : '暂时无法保存机票预算');
    } finally {
      setSavingFlightQuote(null);
    }
  }

  async function saveLodgingEstimate() {
    const totalYuan = Number(lodgingBudgetYuan);
    if (!Number.isFinite(totalYuan) || totalYuan <= 0) {
      Alert.alert('请输入有效金额', '请填写所有房间、整个行程的住宿合计');
      return;
    }
    setSavingLodging(true);
    try {
      await updateTripLodgingBudget(tripId, {
        lodging_budget_cents: Math.round(totalYuan * 100),
        lodging_budget_source: 'manual',
      });
      Alert.alert('已计入住宿预算', `来源：手动输入 · 全程合计 ¥${Math.round(totalYuan).toLocaleString('zh-CN')}`);
    } catch (e) {
      Alert.alert('保存失败', e instanceof ApiError ? e.userMessage : '暂时无法保存住宿预算');
    } finally {
      setSavingLodging(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={embedded ? [] : ['top', 'bottom']}>
      {!embedded && <PageHeader title="比价" />}
      {!embedded && <TripNavigation tripId={tripId} active="compare" />}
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
          <>
            <WLCard>
              <Text style={styles.filterTitle}>{trip?.destination_city ?? '目的地'} · {trip?.start_date ?? ''}</Text>
              <View style={styles.airports}>
                <AirportSearchField
                  label="出发城市或机场（自动记住）"
                  value={from}
                  onChange={setFrom}
                  placeholder="例如：北京、Beijing 或 PEK"
                />
                <View style={styles.routeConnector}>
                  <View style={styles.routeLine} />
                  <View style={styles.routeIcon}>
                    <Text style={styles.arrow}>↓</Text>
                  </View>
                  <View style={styles.routeLine} />
                </View>
                <AirportSearchField
                  label="到达城市或机场"
                  value={to}
                  onChange={setTo}
                  placeholder="例如：东京、Tokyo 或 NRT"
                />
              </View>
              <WLButton label="重新查价" variant="secondary" onPress={() => runSearch('flight')} style={styles.searchButton} />
            </WLCard>
            <WLCard>
              <Text style={styles.filterTitle}>手动确认机票预算</Text>
              <Text style={styles.trainNotice}>Travelpayouts 没有缓存结果时，请在第三方页面查询后填写。未保存的价格不会进入预算。</Text>
              <Text style={styles.inputLabel}>每人往返总价（元）</Text>
              <TextInput
                value={flightBudgetYuan}
                onChangeText={(value) => setFlightBudgetYuan(value.replace(/[^0-9.]/g, ''))}
                placeholder="例如 1800"
                placeholderTextColor={colors.inkTertiary}
                keyboardType="decimal-pad"
                style={styles.textInput}
              />
              <WLButton label={savingFlight ? '正在保存…' : '计入交通预算'} disabled={savingFlight} onPress={() => { void saveFlightEstimate(); }} style={styles.searchButton} />
            </WLCard>
          </>
        ) : null}

        {tab === 'train' ? (
          <WLCard>
            <Text style={styles.filterTitle}>国内火车 · {trip?.start_date ?? ''}</Text>
            <Text style={styles.trainNotice}>
              铁路12306没有公开开发者查价接口。请前往官方渠道查询，再把每人往返总价填回这里。
            </Text>
            <Text style={styles.inputLabel}>出发站</Text>
            <TextInput
              value={trainFrom}
              onChangeText={setTrainFrom}
              placeholder="例如：北京南站"
              placeholderTextColor={colors.inkTertiary}
              style={styles.textInput}
            />
            <Text style={styles.inputLabel}>到达站</Text>
            <TextInput
              value={trainTo}
              onChangeText={setTrainTo}
              placeholder="例如：上海虹桥站"
              placeholderTextColor={colors.inkTertiary}
              style={styles.textInput}
            />
            <Text style={styles.inputLabel}>每人往返预算（元）</Text>
            <TextInput
              value={trainBudgetYuan}
              onChangeText={(value) => setTrainBudgetYuan(value.replace(/[^0-9.]/g, ''))}
              placeholder="查询后填写，例如 1106"
              placeholderTextColor={colors.inkTertiary}
              keyboardType="decimal-pad"
              style={styles.textInput}
            />
            {trip && Number(trainBudgetYuan) > 0 ? (
              <Text style={styles.trainTotal}>
                {trip.party_size} 人预计合计 ¥{Math.round(Number(trainBudgetYuan) * trip.party_size).toLocaleString('zh-CN')}
              </Text>
            ) : null}
            <View style={styles.trainActions}>
              <WLButton label="打开铁路12306" variant="secondary" onPress={() => { void open12306(); }} style={styles.actionButton} />
              <WLButton label={savingTrain ? '正在保存…' : '计入交通预算'} disabled={savingTrain} onPress={() => { void saveTrainEstimate(); }} style={styles.actionButton} />
            </View>
          </WLCard>
        ) : null}

        {tab === 'hotel' ? (
          <WLCard>
            <Text style={styles.filterTitle}>确认住宿预算</Text>
            <Text style={styles.trainNotice}>
              当前没有可信的酒店报价 API。请打开下方第三方搜索入口，确认后填写所有房间、整个行程的住宿合计。
            </Text>
            <Text style={styles.inputLabel}>全程住宿总价（元）</Text>
            <TextInput
              value={lodgingBudgetYuan}
              onChangeText={(value) => setLodgingBudgetYuan(value.replace(/[^0-9.]/g, ''))}
              placeholder="例如 3200"
              placeholderTextColor={colors.inkTertiary}
              keyboardType="decimal-pad"
              style={styles.textInput}
            />
            <WLButton label={savingLodging ? '正在保存…' : '计入住宿预算'} disabled={savingLodging} onPress={() => { void saveLodgingEstimate(); }} style={styles.searchButton} />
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
              savingQuote={savingFlightQuote === `${quote.provider}-${quote.carrier}-${quote.depart}`}
              onOpen={() => openBooking(quote)}
              onUsePrice={() => useFlightQuote(quote)}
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

      </ScrollView>
    </SafeAreaView>
  );
}

function FlightCard({ quote, cheapest, opening, savingQuote, onOpen, onUsePrice }: {
  quote: FlightQuote;
  cheapest: boolean;
  opening: boolean;
  savingQuote: boolean;
  onOpen: () => void;
  onUsePrice: () => void;
}) {
  const provider = providerLabel(quote.provider);
  const fallback = quote.price_cents === null;
  const cachedReference = quote.provider === 'travelpayouts';
  return (
    <WLCard>
      <View style={styles.cardHeader}>
        <View style={styles.grow}>
          <Text style={styles.provider}>{provider}{cachedReference ? ' · 近期缓存参考价' : ''}</Text>
          <Text style={styles.detail}>
            {quote.carrier || '搜索页'} · {quote.depart && quote.arrive ? `${quote.depart}–${quote.arrive}` : '时间以供应商为准'}
          </Text>
          <Text style={styles.detail}>{quote.stops === 0 ? '直飞' : quote.stops ? `经停 ${quote.stops} 次` : '航班详情待查询'}</Text>
        </View>
        <View style={styles.priceBlock}>
          {cheapest ? <WLTag label="最便宜" tone="primary" /> : null}
          <Text style={[styles.price, fallback && styles.pendingPrice]}>
            {priceLabel(quote.price_cents, quote.currency)}{cachedReference && !fallback ? '/人' : ''}
          </Text>
        </View>
      </View>
      <View style={styles.quoteActions}>
        {!fallback ? (
          <WLButton
            label={savingQuote ? '正在保存…' : '采用此参考价'}
            variant="secondary"
            disabled={savingQuote || opening}
            onPress={onUsePrice}
            style={styles.actionButton}
          />
        ) : null}
        <WLButton
          label={opening ? '正在打开…' : fallback ? `去${provider}查价` : cachedReference ? `去${provider}查看` : `去${provider}预订`}
          disabled={opening || savingQuote}
          onPress={onOpen}
          style={styles.actionButton}
        />
      </View>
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
  airports: { gap: space.xs },
  routeConnector: { height: 24, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg },
  routeLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  routeIcon: { width: 28, height: 24, alignItems: 'center', justifyContent: 'center' },
  arrow: { ...typography.body, color: colors.primary, fontWeight: '700' },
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
  trainNotice: { ...typography.caption, color: colors.inkSecondary, marginBottom: space.sm },
  inputLabel: { ...typography.caption, color: colors.inkSecondary, marginTop: space.sm, marginBottom: space.xs },
  textInput: { ...typography.body, color: colors.ink, backgroundColor: colors.bgMuted, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: space.md, paddingVertical: space.sm },
  trainTotal: { ...typography.body, color: colors.primary, fontWeight: '700', marginTop: space.md },
  trainActions: { flexDirection: 'row', gap: space.sm, marginTop: space.md },
  quoteActions: { flexDirection: 'row', gap: space.sm },
});
