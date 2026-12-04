import { useCallback, useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { colors, radius, space, typography } from '@/core/design-system';
import { useI18n } from '@/core/i18n';
import { Text } from '@/core/i18n/native';
import { getTripMembers, type TripMember } from '@/features/members/api';

export function TripMemberAvatars({ tripId }: { tripId: string }) {
  const [members, setMembers] = useState<TripMember[]>([]);
  const { language } = useI18n();
  const router = useRouter();
  useFocusEffect(useCallback(() => { let active = true; void getTripMembers(tripId).then((result) => { if (active) setMembers(result); }).catch(() => { if (active) setMembers([]); }); return () => { active = false; }; }, [tripId]));
  return <Pressable accessibilityRole="button" onPress={() => router.push(`/trips/${tripId}/members` as Href)} style={styles.row}>
    <View style={styles.avatars}>{members.slice(0, 5).map((member) => <Avatar key={member.user_id} member={member} />)}</View>
    <Text style={styles.label}>{language === 'zh' ? '同行成员' : 'Travelers'}{members.length ? ` · ${members.length}` : ''} ›</Text>
  </Pressable>;
}
function Avatar({ member }: { member: TripMember }) {
  const [failed, setFailed] = useState<string | null>(null);
  const uri = member.profile?.avatar_url?.trim();
  return <View style={styles.avatar}>{uri && uri !== failed ? <Image source={{ uri }} style={styles.image} onError={() => setFailed(uri)} /> : <Text style={styles.initial}>{(member.profile?.display_name?.trim() || '旅').slice(0, 1)}</Text>}</View>;
}
const styles = StyleSheet.create({ row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.sm, borderRadius: radius.md, backgroundColor: colors.surface }, avatars: { flexDirection: 'row', gap: 4 }, avatar: { width: 34, height: 34, borderRadius: 17, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft }, image: { width: 34, height: 34 }, initial: { color: colors.primary, fontWeight: '700' }, label: { ...typography.body, color: colors.primary, fontWeight: '700' } });
