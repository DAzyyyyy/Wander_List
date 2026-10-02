// 轮询一个生成任务直到成功 / 失败。runId 变了（重新生成）就从头开始。
import { useEffect, useState } from 'react';
import { getRunStatus, type RunStatus } from './api';

const POLL_MS = 1500;
const TICK_MS = 500; // 估算步骤用的计时刷新
const MAX_CONSECUTIVE_ERRORS = 5; // 连续这么多次连不上才放弃
export const SLOW_AFTER_MS = 40_000; // 超过这个时间提示「比平时久一点」

export type RunState =
  | { phase: 'running'; run: RunStatus | null; elapsedMs: number }
  | { phase: 'succeeded'; run: RunStatus; elapsedMs: number }
  | { phase: 'failed'; run: RunStatus; elapsedMs: number }
  | { phase: 'unreachable'; run: RunStatus | null; elapsedMs: number };

export function useGenerationRun(runId: string | undefined): { state: RunState; resume: () => void } {
  const [state, setState] = useState<RunState>({ phase: 'running', run: null, elapsedMs: 0 });
  const [attempt, setAttempt] = useState(0); // 「连不上」后点重试，重新开始轮询（不重置计时）

  useEffect(() => {
    setState({ phase: 'running', run: null, elapsedMs: 0 });
  }, [runId]);

  useEffect(() => {
    if (!runId) return;
    const controller = new AbortController();
    let pollTimer: ReturnType<typeof setTimeout> | undefined;
    let errors = 0;
    let stopped = false;

    const ticker = setInterval(() => {
      setState((s) => (s.phase === 'running' ? { ...s, elapsedMs: s.elapsedMs + TICK_MS } : s));
    }, TICK_MS);

    const stop = () => {
      stopped = true;
      clearInterval(ticker);
      clearTimeout(pollTimer);
    };

    async function poll() {
      try {
        const run = await getRunStatus(runId!, controller.signal);
        if (stopped) return;
        errors = 0;
        if (run.status === 'succeeded') {
          stop();
          setState((s) => ({ phase: 'succeeded', run, elapsedMs: s.elapsedMs }));
          return;
        }
        if (run.status === 'failed') {
          stop();
          setState((s) => ({ phase: 'failed', run, elapsedMs: s.elapsedMs }));
          return;
        }
        setState((s) => ({ phase: 'running', run, elapsedMs: s.elapsedMs }));
      } catch (e) {
        if (stopped || controller.signal.aborted) return;
        console.warn('getRunStatus failed', e);
        errors += 1;
        if (errors >= MAX_CONSECUTIVE_ERRORS) {
          stop();
          setState((s) => ({ phase: 'unreachable', run: s.run, elapsedMs: s.elapsedMs }));
          return;
        }
      }
      pollTimer = setTimeout(poll, POLL_MS);
    }

    if (attempt > 0) setState((s) => ({ phase: 'running', run: s.run, elapsedMs: s.elapsedMs }));
    poll();

    return () => {
      stop();
      controller.abort();
    };
  }, [runId, attempt]);

  return { state, resume: () => setAttempt((n) => n + 1) };
}
