import {
  useCallback,
  useEffect,
  useState } from 'react';
import { RefreshControl, ScrollView, Share, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import QRCode from 'react-native-qrcode-svg';
import { colors, radius, space, typography, WLButton, WLCard, WLEmptyState, WLLoadingState, WLTag } from '@/core/design-system';
import { ApiError } from '@/core/network/apiClient';
import { supabase } from '@/core/supabase/client';
import { getTripMembers, leaveTrip, type TripMember } from '@/features/members/api';
import { generateFinalSettlement } from '@/features/expenses/settlement/settlementApi';
import { Alert, Text } from '@/core/i18n/native';
import { useI18n } from '@/core/i18n';

type TripSummary = { title: string; invite_code: string | null; party_size: number };

export default function TripMembersScreen() {
  const { tripId } = useLocalSearchParams<{ tripId: string }>();
  const [trip, setTrip] = useState<TripSummary | null>(null);
  const [members, setMembers] = useState<TripMember[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [settling, setSettling] = useState(false);
  const { language } = useI18n();

  const load = useCallback(async () => {
    if (!tripId) return;
    setError(null);
    try {
      const [nextMembers, tripResult] = await Promise.all([
        getTripMembers(tripId),
        supabase.from('trips').select('title,invite_code,party_size').eq('id', tripId).single(),
      ]);
      if (tripResult.error) throw tripResult.error;
      setMembers(nextMembers);
      setTrip(tripResult.data as TripSummary);
    } catch (e) {
      setError(e instanceof ApiError ? e.userMessage : '成员信息加载失败');
    } finally {
      setLoading(false);
    }
  }, [tripId]);

  useEffect(() => { void load(); }, [load]);

  async function shareInvite() {
    if (!trip?.invite_code) return;
    await Share.share({
      message: language === 'en'
        ? `Join my Wander List trip “${trip.title}”\nInvite code: ${trip.invite_code}`
        : `来加入我的 Wander List 行程「${trip.title}」\n邀请码：${trip.invite_code}`,
    });
  }

  async function openFinalSettlement() {
    if (!tripId) return;
    setSettling(true);
    try {
      await generateFinalSettlement(tripId);
      router.push(`/trips/${tripId}/settlement?scope=final` as Href);
    } catch {
      Alert.alert('暂时无法结算', '请检查网络后重试');
    } finally {
      setSettling(false);
    }
  }

  function confirmLeave() {
    if (!tripId) return;
    Alert.alert('退出这个行程？', '有未结清账单时系统会阻止退出。', [
      { text: '取消', style: 'cancel' },
      {
        text: '退出', style: 'destructive', onPress: async () => {
          try {
            await leaveTrip(tripId);
            router.replace('/');
          } catch (e) {
            Alert.alert('暂时无法退出', e instanceof ApiError ? e.userMessage : '请稍后重试');
          }
        },
      },
    ]);
  }

  if (loading) return <WLLoadingState message="正在加载同行人…" fill />;
  if (error) return <WLEmptyState title="加载失败" message={error} actionLabel="重试" onAction={load} />;

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={false} onRefresh={load} />}
    >
      <Text style={styles.title}>{trip?.title ?? '同行成员'}</Text>
      <Text style={styles.count}>{members.length} / {trip?.party_size ?? '—'} 人已加入</Text>

      {trip?.invite_code ? (
        <WLCard>
          <Text style={styles.inviteLabel}>同行邀请码</Text>
          <Text selectable style={styles.inviteCode}>{trip.invite_code}</Text>
          <View accessibilityLabel={`邀请码二维码 ${trip.invite_code}`} style={styles.qrWrap}>
            <QRCode
              backgroundColor={colors.surface}
              color={colors.ink}
              size={156}
              value={`wanderlist://trips/join?code=${encodeURIComponent(trip.invite_code)}`}
            />
          </View>
          <WLButton label="分享邀请码" onPress={shareInvite} style={styles.shareButton} />
        </WLCard>
      ) : null}

      <View style={styles.list}>
        {members.map((member) => (
          <WLCard key={member.user_id}>
            <View style={styles.memberRow}>
              <View style={styles.avatar}><Text style={styles.avatarText}>{(member.profile?.display_name ?? '旅').slice(0, 1)}</Text></View>
              <View style={styles.memberText}>
                <Text style={styles.memberName}>{member.profile?.display_name || '未设置昵称'}</Text>
                <Text style={styles.payment}>{member.profile?.payment_note ? '已填写收款备注' : '未填写收款备注'}</Text>
              </View>
              {member.role === 'owner' ? <WLTag label="创建者" tone="primary" /> : <WLTag label="成员" tone="neutral" />}
            </View>
          </WLCard>
        ))}
      </View>

      <WLButton
        label="共享账本 / 记一笔"
        onPress={() => router.push(`/trips/${tripId}/expenses/today` as Href)}
      />
      <WLButton
        label={settling ? '正在汇总全程账单…' : '生成全程结算'}
        variant="secondary"
        disabled={settling}
        onPress={openFinalSettlement}
      />
      <WLButton label="退出行程" variant="ghost" onPress={confirmLeave} style={styles.leaveButton} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: space.lg, gap: space.md, backgroundColor: colors.bgMuted, flexGrow: 1 },
  title: { ...typography.title, color: colors.ink },
  count: { ...typography.body, color: colors.inkSecondary, marginBottom: space.sm },
  inviteLabel: { ...typography.caption, color: colors.inkSecondary, textAlign: 'center' },
  inviteCode: { fontSize: 30, lineHeight: 38, fontWeight: '700', letterSpacing: 7, color: colors.primary, textAlign: 'center' },
  qrWrap: { alignItems: 'center', marginTop: space.md },
  shareButton: { marginTop: space.md },
  list: { gap: space.sm },
  memberRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  avatar: { width: 44, height: 44, borderRadius: radius.pill, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  avatarText: { ...typography.heading, color: colors.primary },
  memberText: { flex: 1 },
  memberName: { ...typography.body, color: colors.ink, fontWeight: '600' },
  payment: { ...typography.caption, color: colors.inkSecondary },
  leaveButton: { marginTop: 'auto' },
});
