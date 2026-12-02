'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useAuth } from '@/components/auth-provider';
import { apiFetch } from '@/lib/api';
import { getAccessToken } from '@/lib/auth-storage';
import { LIVE_EVENT } from '@/lib/live-refresh';
import { playNotificationSound, unlockNotificationSound } from '@/lib/notification-sound';

export type BadgeSummary = {
  submissions: {
    count: number;
    byId: Record<
      string,
      {
        unread: boolean;
        unreadCount: number;
        actionRequired: boolean;
        reasons: string[];
      }
    >;
  };
  reservations: {
    count: number;
    byId: Record<
      string,
      {
        unseen: boolean;
        actionRequired: boolean;
        reasons: string[];
        submissionId?: string | null;
      }
    >;
  };
};

type NotificationsContextValue = {
  badge: BadgeSummary | null;
  refreshBadge: () => Promise<void>;
  markSubmissionSeen: (id: string) => Promise<void>;
  markSessionsSeen: (sessionIds?: string[]) => Promise<void>;
};

const emptyBadge: BadgeSummary = {
  submissions: { count: 0, byId: {} },
  reservations: { count: 0, byId: {} },
};

const NotificationsContext = createContext<NotificationsContextValue | null>(null);

const POLL_MS = 5_000;

function badgeAlertWeight(b: BadgeSummary) {
  let w = 0;
  for (const row of Object.values(b.submissions.byId)) {
    w += row.unreadCount || (row.unread ? 1 : 0);
    if (row.actionRequired) w += Math.max(1, row.reasons.length);
  }
  for (const row of Object.values(b.reservations.byId)) {
    if (row.unseen) w += 1;
    if (row.actionRequired) w += Math.max(1, row.reasons.length);
  }
  return w;
}

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { ready, isAuthenticated } = useAuth();
  const [badge, setBadge] = useState<BadgeSummary | null>(null);
  const alertWeightRef = useRef<number | null>(null);
  const soundCooldownRef = useRef(0);

  const refreshBadge = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setBadge(null);
      alertWeightRef.current = null;
      return;
    }
    try {
      const data = await apiFetch<BadgeSummary>('/notifications/badge', {
        accessToken: token,
      });
      const nextWeight = badgeAlertWeight(data);
      const prevWeight = alertWeightRef.current;
      alertWeightRef.current = nextWeight;
      setBadge(data);

      // Dźwięk tylko przy wzroście (nie przy pierwszym odczycie / odznaczaniu)
      if (prevWeight != null && nextWeight > prevWeight) {
        const now = Date.now();
        if (now - soundCooldownRef.current > 1200) {
          soundCooldownRef.current = now;
          playNotificationSound();
        }
      }
    } catch {
      /* cicho — badge nie blokuje UI */
    }
  }, []);

  const markSubmissionSeen = useCallback(
    async (id: string) => {
      const token = getAccessToken();
      if (!token) return;
      try {
        await apiFetch(`/notifications/submissions/${id}/seen`, {
          method: 'POST',
          accessToken: token,
          body: JSON.stringify({}),
        });
        setBadge((prev) => {
          if (!prev?.submissions.byId[id]) return prev;
          const byId = { ...prev.submissions.byId };
          const row = byId[id];
          // Unread znika; akcje (akceptacja wyceny / docs / book) zostają
          if (row.actionRequired && row.reasons.length > 0) {
            byId[id] = { ...row, unread: false, unreadCount: 0 };
          } else {
            delete byId[id];
          }
          const count = Object.values(byId).filter(
            (r) => r.unread || r.reasons.includes('accept_quote'),
          ).length;
          return { ...prev, submissions: { count, byId } };
        });
        void refreshBadge();
      } catch {
        /* ignore */
      }
    },
    [refreshBadge],
  );

  const markSessionsSeen = useCallback(
    async (sessionIds?: string[]) => {
      const token = getAccessToken();
      if (!token) return;
      try {
        await apiFetch('/notifications/sessions/seen', {
          method: 'POST',
          accessToken: token,
          body: JSON.stringify(sessionIds?.length ? { sessionIds } : {}),
        });
        setBadge((prev) => {
          if (!prev) return prev;
          const byId = { ...prev.reservations.byId };
          const ids = sessionIds?.length ? sessionIds : Object.keys(byId);
          for (const id of ids) {
            const row = byId[id];
            if (!row) continue;
            if (row.actionRequired) {
              byId[id] = { ...row, unseen: false };
            } else {
              delete byId[id];
            }
          }
          return {
            ...prev,
            reservations: { count: Object.keys(byId).length, byId },
          };
        });
        void refreshBadge();
      } catch {
        /* ignore */
      }
    },
    [refreshBadge],
  );

  useEffect(() => {
    const unlock = () => unlockNotificationSound();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (!isAuthenticated) {
      setBadge(null);
      alertWeightRef.current = null;
      return;
    }
    void refreshBadge();
    const id = window.setInterval(() => {
      if (document.hidden) return;
      void refreshBadge();
    }, POLL_MS);
    const onFocus = () => void refreshBadge();
    const onLive = () => void refreshBadge();
    window.addEventListener('focus', onFocus);
    window.addEventListener(LIVE_EVENT, onLive);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener(LIVE_EVENT, onLive);
    };
  }, [ready, isAuthenticated, refreshBadge]);

  const value = useMemo(
    () => ({
      badge: badge ?? (isAuthenticated ? emptyBadge : null),
      refreshBadge,
      markSubmissionSeen,
      markSessionsSeen,
    }),
    [badge, isAuthenticated, refreshBadge, markSubmissionSeen, markSessionsSeen],
  );

  return (
    <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>
  );
}

export function useNotifications() {
  const ctx = useContext(NotificationsContext);
  if (!ctx) {
    throw new Error('useNotifications musi być użyty wewnątrz NotificationsProvider');
  }
  return ctx;
}

export function NavDot({ show, label }: { show: boolean; label: string }) {
  if (!show) return null;
  return (
    <span className="nav-dot" aria-label={label} title={label}>
      <span className="sr-only">{label}</span>
    </span>
  );
}
