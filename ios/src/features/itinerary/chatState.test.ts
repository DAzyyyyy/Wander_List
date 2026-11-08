import { describe, expect, it } from 'vitest';
import { canSend, changeNote, historyFor, HISTORY_TURNS, type ChatMessage } from './chatState';

const msg = (id: string, role: 'user' | 'assistant', content: string, error = false): ChatMessage => ({ id, role, content, error });

describe('historyFor', () => {
  it('drops the greeting and error bubbles', () => {
    const h = historyFor([msg('greeting', 'assistant', 'hi'), msg('1', 'user', '累了'), msg('2', 'assistant', '网络不好', true)]);
    expect(h).toEqual([{ role: 'user', content: '累了' }]);
  });

  it('keeps only the most recent turns', () => {
    const many = Array.from({ length: 10 }, (_, i) => msg(String(i), i % 2 ? 'assistant' : 'user', `m${i}`));
    const h = historyFor(many);
    expect(h).toHaveLength(HISTORY_TURNS);
    expect(h.at(-1)?.content).toBe('m9');
  });
});

describe('changeNote', () => {
  it('counts only successful actions', () => {
    expect(changeNote([{ op: 'remove', ok: true }, { op: 'replace', ok: false }])).toBe('已修改 1 处，行程已更新');
    expect(changeNote([{ op: 'remove', ok: false }])).toBeUndefined();
    expect(changeNote([])).toBeUndefined();
  });
});

describe('canSend', () => {
  it('needs text, not too long, not while waiting', () => {
    expect(canSend('  ', false)).toBe(false);
    expect(canSend('累了', true)).toBe(false);
    expect(canSend('累了', false)).toBe(true);
    expect(canSend('长'.repeat(301), false)).toBe(false);
  });
});
