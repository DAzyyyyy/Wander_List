// AI 对话的纯函数（可单测）：消息列表、发给服务端的历史、改动摘要。
import type { ChatActionResult } from './chatApi';

export type ChatTurn = { role: 'user' | 'assistant'; content: string };
export type ChatMessage = ChatTurn & { id: string; note?: string; error?: boolean };

export const MESSAGE_MAX = 300;
export const HISTORY_TURNS = 6;

export const GREETING = '想怎么改行程？直接告诉我，比如「今天累了不想玩了」或「把第一站换一个」。';

/** 输入框上方的快捷说法，点了直接发送 */
export const SUGGESTIONS = ['今天累了，不想玩了', '今天轻松一点', '换掉今天第一站', '晚一点出门'];

/** 发给服务端的最近几轮（不含开场白、出错提示） */
export function historyFor(messages: ChatMessage[]): ChatTurn[] {
  return messages
    .filter((m) => m.id !== 'greeting' && !m.error)
    .slice(-HISTORY_TURNS)
    .map(({ role, content }) => ({ role, content }));
}

/** 回复下面的小字：改了几处 */
export function changeNote(actions: ChatActionResult[]): string | undefined {
  const ok = actions.filter((a) => a.ok).length;
  return ok > 0 ? `已修改 ${ok} 处，行程已更新` : undefined;
}

/** 输入是否能发送 */
export function canSend(text: string, pending: boolean): boolean {
  const t = text.trim();
  return !pending && t.length > 0 && t.length <= MESSAGE_MAX;
}
