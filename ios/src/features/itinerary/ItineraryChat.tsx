// 行程页下半部分的 AI 对话框（11-07 真机测试第 3 条）：一句话改行程，比如「今天累了不想玩了」。
// 服务端（C 的 /api/itinerary/chat）理解后直接改库；这里改完通知父组件静默重读行程。
// 对话只存在内存里，离开页面就清空；最近几轮作为 history 发给服务端，方便「再换一个」这类追问。
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  useRef,
  useState } from 'react';
import { ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type ScrollViewInstance,
} from 'react-native';
import { colors, radius, space, typography } from '@/core/design-system';
import { ApiError } from '@/core/network/apiClient';
import { sendChat } from './chatApi';
import { canSend, changeNote, GREETING, historyFor, MESSAGE_MAX, SUGGESTIONS, type ChatMessage } from './chatState';
import { Text, TextInput } from '@/core/i18n/native';

type Props = {
  itineraryId: string | null;
  dayIndex: number;
  /** 离线、没有行程时不能用 */
  disabled?: boolean;
  /** 服务端改了行程之后调用（父组件静默重读） */
  onChanged: () => Promise<void> | void;
  /** 收起 / 展开，父组件据此给卡片区让出空间 */
  expanded: boolean;
  onToggle: () => void;
};

let seq = 0;
const nextId = () => `m${++seq}`;

export function ItineraryChat({ itineraryId, dayIndex, disabled, onChanged, expanded, onToggle }: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>([{ id: 'greeting', role: 'assistant', content: GREETING }]);
  const [text, setText] = useState('');
  const [pending, setPending] = useState(false);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const usable = !disabled && itineraryId !== null;

  async function send(raw: string) {
    const message = raw.trim();
    if (!usable || !itineraryId || !canSend(message, pending)) return;
    const history = historyFor(messages);
    setMessages((m) => [...m, { id: nextId(), role: 'user', content: message }]);
    setText('');
    setPending(true);
    if (!expanded) onToggle();
    try {
      const res = await sendChat({ itineraryId, message, dayIndex, history });
      setMessages((m) => [...m, { id: nextId(), role: 'assistant', content: res.reply || '好的。', note: changeNote(res.actions) }]);
      if (res.affected_item_ids.length > 0) await onChanged();
    } catch (e) {
      console.warn('itinerary chat failed', e);
      const content = e instanceof ApiError ? e.userMessage : '没连上，稍后再试';
      setMessages((m) => [...m, { id: nextId(), role: 'assistant', content, error: true }]);
    } finally {
      setPending(false);
    }
  }

  const onlyGreeting = messages.length === 1;

  return (
    <View style={[styles.panel, expanded ? styles.panelExpanded : null]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={expanded ? '收起 AI 助手' : '展开 AI 助手'}
        onPress={onToggle}
        style={styles.header}
        hitSlop={4}
      >
        <Ionicons name="sparkles" size={16} color={colors.primary} />
        <Text style={styles.headerTitle}>AI 改行程</Text>
        <Ionicons name={expanded ? 'chevron-down' : 'chevron-up'} size={18} color={colors.inkSecondary} />
      </Pressable>

      {expanded ? (
        <ScrollView
          ref={scrollRef}
          style={styles.messages}
          contentContainerStyle={styles.messagesContent}
          onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
          keyboardShouldPersistTaps="handled"
        >
          {messages.map((m) => (
            <View key={m.id} style={[styles.row, m.role === 'user' ? styles.rowUser : null]}>
              <View style={[styles.bubble, m.role === 'user' ? styles.bubbleUser : styles.bubbleBot, m.error ? styles.bubbleError : null]}>
                <Text style={[styles.bubbleText, m.role === 'user' ? styles.bubbleTextUser : null]}>{m.content}</Text>
                {m.note ? <Text style={styles.note}>{m.note}</Text> : null}
              </View>
            </View>
          ))}
          {pending ? (
            <View style={styles.row}>
              <View style={[styles.bubble, styles.bubbleBot, styles.thinking]}>
                <ActivityIndicator size="small" color={colors.inkSecondary} />
                <Text style={styles.thinkingText}>正在帮你改…</Text>
              </View>
            </View>
          ) : null}
          {onlyGreeting && usable ? (
            <View style={styles.chips}>
              {SUGGESTIONS.map((s) => (
                <Pressable key={s} accessibilityRole="button" onPress={() => void send(s)} style={styles.chip}>
                  <Text style={styles.chipText}>{s}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </ScrollView>
      ) : null}

      <View style={styles.inputRow}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={usable ? `对第 ${dayIndex} 天的安排说点什么…` : '离线时不能用 AI 修改'}
          placeholderTextColor={colors.inkTertiary}
          editable={usable && !pending}
          maxLength={MESSAGE_MAX}
          returnKeyType="send"
          onSubmitEditing={() => void send(text)}
          onFocus={() => {
            if (!expanded) onToggle();
          }}
          style={styles.input}
          accessibilityLabel="告诉 AI 怎么改行程"
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="发送"
          disabled={!usable || !canSend(text, pending)}
          onPress={() => void send(text)}
          style={[styles.send, !usable || !canSend(text, pending) ? styles.sendDisabled : null]}
        >
          <Ionicons name="arrow-up" size={18} color={colors.white} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  panelExpanded: { flex: 0.9 }, // 和卡片区（flex 1）大约对半分，卡片稍大一点
  header: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.xs },
  headerTitle: { ...typography.caption, fontWeight: '600', color: colors.ink, flex: 1 },
  messages: { flex: 1 },
  messagesContent: { paddingHorizontal: space.lg, paddingVertical: space.sm, gap: space.sm },
  row: { flexDirection: 'row' },
  rowUser: { justifyContent: 'flex-end' },
  bubble: { maxWidth: '82%', paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.md },
  bubbleBot: { backgroundColor: colors.bgMuted, borderTopLeftRadius: radius.sm / 2 },
  bubbleUser: { backgroundColor: colors.primary, borderTopRightRadius: radius.sm / 2 },
  bubbleError: { backgroundColor: colors.dangerSoft },
  bubbleText: { ...typography.body, color: colors.ink },
  bubbleTextUser: { color: colors.white },
  note: { ...typography.caption, color: colors.success, marginTop: space.xs },
  thinking: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  thinkingText: { ...typography.caption, color: colors.inkSecondary },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { paddingHorizontal: space.md, paddingVertical: space.xs + 2, borderRadius: radius.pill, backgroundColor: colors.primarySoft },
  chipText: { ...typography.caption, color: colors.primary, fontWeight: '600' },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.sm },
  input: {
    flex: 1,
    ...typography.body,
    color: colors.ink,
    backgroundColor: colors.bgMuted,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  send: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
  sendDisabled: { backgroundColor: colors.inkTertiary },
});
