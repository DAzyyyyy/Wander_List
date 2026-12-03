import { useEffect, useRef, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Switch, View, type ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, space, typography, WLButton } from '@/core/design-system';
import { Alert, Text, TextInput } from '@/core/i18n/native';
import { useI18n } from '@/core/i18n';
import { supabase } from '@/core/supabase/client';
import { PageHeader } from '@/features/profile/PageHeader';

export default function PublishTripScreen() {
  const router = useRouter();
  const { tripId } = useLocalSearchParams<{ tripId: string }>();
  const { language } = useI18n();
  const zh = language === 'zh';
  const scrollRef = useRef<ScrollViewInstance>(null);
  const [anonymous, setAnonymous] = useState(false);
  const [rating, setRating] = useState(0);
  const [review, setReview] = useState('');
  const [exists, setExists] = useState(false);
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    let active = true;
    void (async () => {
      const { data, error } = await supabase.rpc('my_community_publication', { p_trip_id: tripId });
      if (!active) return;
      if (error) Alert.alert(zh ? '加载失败' : 'Unable to load', error.message);
      else if (data?.[0]) { setExists(true); setAnonymous(data[0].anonymous); setRating(data[0].rating); setReview(data[0].review); }
      setBusy(false);
    })();
    return () => { active = false; };
  }, [tripId, zh]);
  async function save() {
    if (!rating || !review.trim()) { Alert.alert(zh ? '请填写评分和评价' : 'Please add a rating and review'); return; }
    setBusy(true);
    const { error } = await supabase.rpc('schedule_community_publication', { p_trip_id: tripId, p_anonymous: anonymous, p_rating: rating, p_review: review.trim() });
    setBusy(false);
    if (error) Alert.alert(zh ? '发布设置失败' : 'Could not save', error.message);
    else { setExists(true); router.replace({ pathname: '/(app)/(tabs)/trips', params: { tab: 'published' } }); }
  }
  function revoke() {
    Alert.alert(zh ? '取消发布？' : 'Remove publication?', zh ? '路线将不再出现在社区。' : 'This route will no longer appear in Community.', [
      { text: zh ? '返回' : 'Cancel', style: 'cancel' },
      { text: zh ? '确认取消' : 'Remove', style: 'destructive', onPress: () => { void (async () => {
        setBusy(true); const { error } = await supabase.rpc('revoke_community_publication', { p_trip_id: tripId }); setBusy(false);
        if (error) Alert.alert(zh ? '操作失败' : 'Could not remove', error.message); else setExists(false);
      })(); } },
    ]);
  }
  return <SafeAreaView style={styles.safe}><PageHeader title={zh ? '发布到社区' : 'Publish to Community'} /><KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView ref={scrollRef} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets>
    <Text style={styles.title}>{zh ? '分享你的旅程' : 'Share your trip'}</Text>
    <Text style={styles.body}>{zh ? '保存后，行程结束并在全球所有时区过完最后一天后，路线会自动公开到社区。你可以随时取消发布。' : 'Once saved, your route appears in Community after its final day has ended in every time zone. You can remove it anytime.'}</Text>
    <Text style={styles.body}>{zh ? '公开城市、景点和餐厅名称、评分及评价。不会公开邀请码、成员、费用、住宿或私人备注；行程改动也会反映在公开路线中。请勿在地点名称或评价中填写隐私信息。' : 'City, attraction and restaurant names, your rating and review are public. Invite codes, members, expenses, lodging and private notes stay private. Later itinerary edits will appear publicly. Avoid private information in titles or reviews.'}</Text>
    <View style={styles.row}><Text style={styles.label}>{zh ? '匿名发布' : 'Publish anonymously'}</Text><Switch value={anonymous} onValueChange={setAnonymous} /></View>
    <Text style={styles.label}>{zh ? '为这段旅程打分' : 'Rate your trip'}</Text>
    <View style={styles.stars}>{[1, 2, 3, 4, 5].map((star) => <Pressable key={star} accessibilityRole="button" accessibilityLabel={`${star} ${zh ? '星' : 'stars'}`} onPress={() => setRating(star)}><Text style={styles.star}>{star <= rating ? '★' : '☆'}</Text></Pressable>)}</View>
    <Text style={styles.label}>{zh ? '你的评价（公开）' : 'Your review (public)'}</Text>
    <TextInput onFocus={() => setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 300)} multiline maxLength={1000} value={review} onChangeText={setReview} placeholder={zh ? '分享这段旅程的体验与建议…' : 'Share your experience and tips…'} style={styles.input} />
    <WLButton label={exists ? (zh ? '更新发布设置' : 'Update publication') : (zh ? '确认发布' : 'Confirm publication')} disabled={busy} onPress={() => void save()} />
    {exists && <WLButton label={zh ? '取消发布' : 'Remove publication'} variant="secondary" disabled={busy} onPress={revoke} />}
  </ScrollView></KeyboardAvoidingView></SafeAreaView>;
}
const styles = StyleSheet.create({
  flex: { flex: 1 }, safe: { flex: 1, backgroundColor: colors.bg }, content: { padding: space.md, gap: space.md, paddingBottom: space.xxl },
  title: { ...typography.heading, color: colors.ink }, body: { ...typography.body, color: colors.inkSecondary }, label: { ...typography.body, color: colors.ink, fontWeight: '700' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, stars: { flexDirection: 'row', gap: space.sm }, star: { fontSize: 36, color: colors.primary },
  input: { minHeight: 120, padding: space.md, backgroundColor: colors.surface, borderRadius: radius.md, color: colors.ink, textAlignVertical: 'top' },
});
