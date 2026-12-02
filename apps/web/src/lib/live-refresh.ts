'use client';

import { useEffect, useRef } from 'react';

const CHANNEL = 'nsm-live';
export const LIVE_EVENT = 'nsm:live-refresh';

/** Natychmiastowe odświeżenie otwartych widoków (ta sama / inne karty). */
export function notifyLiveRefresh(detail?: { scope?: string }) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(LIVE_EVENT, { detail }));
  try {
    const bc = new BroadcastChannel(CHANNEL);
    bc.postMessage(detail ?? {});
    bc.close();
  } catch {
    /* starsze przeglądarki */
  }
}

/**
 * Odświeżanie „na żywo”: polling + focus/visibility + eventy lokalne/BroadcastChannel.
 */
export function useLivePoll(
  refresh: () => void | Promise<void>,
  opts?: {
    intervalMs?: number;
    enabled?: boolean;
    /** Zmiana klucza restartuje poll (np. id zasobu). */
    key?: string | number | null;
  },
) {
  const intervalMs = opts?.intervalMs ?? 2000;
  const enabled = opts?.enabled ?? true;
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    const run = () => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      void Promise.resolve(refreshRef.current()).catch(() => {
        /* chwilowe błędy pollingu ignorujemy */
      });
    };

    run();
    const id = window.setInterval(run, intervalMs);
    const onVis = () => {
      if (!document.hidden) run();
    };
    const onLive = () => run();

    window.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onLive);
    window.addEventListener(LIVE_EVENT, onLive);

    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel(CHANNEL);
      bc.onmessage = () => run();
    } catch {
      /* ignore */
    }

    return () => {
      cancelled = true;
      window.clearInterval(id);
      window.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', onLive);
      window.removeEventListener(LIVE_EVENT, onLive);
      bc?.close();
    };
  }, [enabled, intervalMs, opts?.key]);
}
