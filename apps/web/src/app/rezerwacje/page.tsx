'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  DEPOSIT_PAYMENT_STATUS_LABELS,
  DepositPaymentStatus,
  SESSION_STATUS_LABELS,
  SESSION_TYPE_LABELS,
  SessionStatus,
  SessionType,
} from '@nsm/shared';
import { EmptyState } from '@/components/empty-state';
import { useNotifications } from '@/components/notifications-provider';
import { PageHero } from '@/components/page-hero';
import {
  SessionDocumentDto,
  SessionDocumentsPanel,
} from '@/components/session-documents';
import { apiFetch, ApiError } from '@/lib/api';
import { getAccessToken, getStoredUser } from '@/lib/auth-storage';
import { notifyLiveRefresh, useLivePoll } from '@/lib/live-refresh';

type SessionRow = {
  id: string;
  artistId: string;
  startsAt: string;
  endsAt: string;
  status: SessionStatus;
  type: SessionType;
  sessionIndex: number;
  canPayDeposit?: boolean;
  canCancel?: boolean;
  canReschedule?: boolean;
  canReopen?: boolean;
  canArchive?: boolean;
  canDelete?: boolean;
  canRestore?: boolean;
  canComplete?: boolean;
  canConfirmManual?: boolean;
  isArchived?: boolean;
  changeWindowHours?: number;
  changeDeadlineAt?: string | null;
  depositAmountPln?: number | null;
  depositExpiresAt?: string | null;
  depositStatus?: DepositPaymentStatus | null;
  depositPaidAt?: string | null;
  documents?: SessionDocumentDto[];
  documentsMissingCount?: number;
  documentsComplete?: boolean;
  documentsOwnerSessionId?: string;
  documentsScope?: 'project' | 'session';
  showDocumentsPanel?: boolean;
  artist?: {
    id?: string;
    artistProfile?: { displayName: string } | null;
    firstName: string | null;
    lastName: string | null;
  };
  client?: { firstName: string | null; lastName: string | null; email: string };
  submission?: {
    id: string;
    style: string;
    bodyPart: string;
    sessionCount?: number | null;
  } | null;
};

type PendingSubmission = {
  id: string;
  style: string;
  bodyPart: string;
  status: string;
  finalPricePln: number | null;
};

type SessionsPage = {
  items: SessionRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

type ProjectGroup = {
  key: string;
  submissionId: string | null;
  style: string | null;
  bodyPart: string | null;
  plannedCount: number | null;
  sessions: SessionRow[];
};

type ListTab = 'planned' | 'done' | 'archive';

/** Kolory dat kolejnych sesji w projekcie (czytelne, bez fioletu). */
const SESSION_TONES = [
  { chip: 'bg-ink text-white', bar: 'bg-ink', soft: 'bg-ink/5 text-ink' },
  { chip: 'bg-[#3d5a4c] text-white', bar: 'bg-[#3d5a4c]', soft: 'bg-[#3d5a4c]/10 text-[#2f463c] dark:bg-[#3d5a4c]/30 dark:text-[#d5e6dc]' },
  { chip: 'bg-[#8b4513] text-white', bar: 'bg-[#8b4513]', soft: 'bg-[#8b4513]/10 text-[#6b3510] dark:bg-[#8b4513]/30 dark:text-[#f0d2b8]' },
  { chip: 'bg-[#4a5568] text-white', bar: 'bg-[#4a5568]', soft: 'bg-[#4a5568]/10 text-[#2d3748] dark:bg-[#4a5568]/35 dark:text-[#e2e8f0]' },
  { chip: 'bg-[#6b4f3a] text-white', bar: 'bg-[#6b4f3a]', soft: 'bg-[#6b4f3a]/10 text-[#4a3628] dark:bg-[#6b4f3a]/35 dark:text-[#eadfd4]' },
  { chip: 'bg-[#2c5282] text-white', bar: 'bg-[#2c5282]', soft: 'bg-[#2c5282]/10 text-[#1a365d] dark:bg-[#2c5282]/35 dark:text-[#d6e4f5]' },
] as const;

function sessionTone(index: number) {
  return SESSION_TONES[(Math.max(1, index) - 1) % SESSION_TONES.length];
}

function isCancelledStatus(status: SessionStatus) {
  return status === 'CANCELLED';
}

function isDoneStatus(status: SessionStatus) {
  return status === 'COMPLETED' || status === 'NO_SHOW';
}

function isPlannedStatus(status: SessionStatus) {
  return !isDoneStatus(status) && !isCancelledStatus(status);
}

function groupProjects(sessions: SessionRow[]): ProjectGroup[] {
  const map = new Map<string, ProjectGroup>();
  for (const s of sessions) {
    const key = s.submission?.id ?? `solo:${s.id}`;
    let g = map.get(key);
    if (!g) {
      g = {
        key,
        submissionId: s.submission?.id ?? null,
        style: s.submission?.style ?? null,
        bodyPart: s.submission?.bodyPart ?? null,
        plannedCount: s.submission?.sessionCount ?? null,
        sessions: [],
      };
      map.set(key, g);
    }
    g.sessions.push(s);
  }

  for (const g of map.values()) {
    g.sessions.sort(
      (a, b) =>
        a.sessionIndex - b.sessionIndex ||
        +new Date(a.startsAt) - +new Date(b.startsAt),
    );
  }

  return [...map.values()].sort((a, b) => {
    const aMax = Math.max(...a.sessions.map((s) => +new Date(s.startsAt)));
    const bMax = Math.max(...b.sessions.map((s) => +new Date(s.startsAt)));
    return bMax - aMax;
  });
}

function formatDay(iso: string) {
  return new Date(iso).toLocaleDateString('pl-PL', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

function formatTimeRange(startsAt: string, endsAt: string) {
  const start = new Date(startsAt).toLocaleTimeString('pl-PL', {
    hour: '2-digit',
    minute: '2-digit',
  });
  const end = new Date(endsAt).toLocaleTimeString('pl-PL', {
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${start}–${end}`;
}

function CollapsibleSessions({
  count,
  defaultOpen,
  children,
}: {
  count: number;
  defaultOpen: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="border-t border-paper-line">
      <div className="px-4 py-2.5 sm:px-5">
        <button
          type="button"
          className="-mx-1 flex w-[calc(100%+0.5rem)] items-center gap-3 rounded-soft px-1 py-1 text-left transition-colors hover:bg-paper-soft/70"
          aria-expanded={open}
          onClick={(e) => {
            e.stopPropagation();
            setOpen((v) => !v);
          }}
        >
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="font-display text-lg tracking-tight text-ink">Sesje</span>
              <span className="text-xs text-ink-faint">
                {count === 1 ? '1 termin' : `${count} terminy`}
              </span>
            </span>
          </span>
          <span
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-paper-line bg-paper-pure text-ink transition-transform duration-200 ${
              open ? 'rotate-180' : ''
            }`}
            aria-hidden
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path
                d="M3.5 5.25 7 8.75l3.5-3.5"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
        </button>
      </div>
      {open ? children : null}
    </div>
  );
}

function ReservationsContent() {
  const router = useRouter();
  const search = useSearchParams();
  const { badge, markSessionsSeen, refreshBadge } = useNotifications();
  const depositParam = search.get('deposit');
  const [depositFlash, setDepositFlash] = useState<'success' | 'cancel' | null>(null);
  const [items, setItems] = useState<SessionRow[]>([]);
  const [archiveItems, setArchiveItems] = useState<SessionRow[]>([]);
  const [pendingSubs, setPendingSubs] = useState<PendingSubmission[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ListTab>('planned');

  useEffect(() => {
    if (depositParam === 'success' || depositParam === 'cancel') {
      setDepositFlash(depositParam);
      router.replace('/rezerwacje', { scroll: false });
    }
  }, [depositParam, router]);

  function dismissDepositFlash() {
    setDepositFlash(null);
  }

  const load = useCallback(async (opts?: { silent?: boolean }) => {
    const token = getAccessToken();
    if (!token) {
      router.replace('/logowanie');
      return;
    }
    const user = getStoredUser();
    if (!opts?.silent) setLoading(true);
    try {
      const activePromise = apiFetch<SessionsPage>('/sessions?page=1&pageSize=100', {
        accessToken: token,
      });
      const archivePromise =
        user?.role === 'ADMIN'
          ? apiFetch<SessionsPage>('/sessions?page=1&pageSize=100&archived=1', {
              accessToken: token,
            }).catch(() => ({ items: [] as SessionRow[] }))
          : Promise.resolve({ items: [] as SessionRow[] });

      const [data, archived] = await Promise.all([activePromise, archivePromise]);
      setItems(data.items);
      setArchiveItems(archived.items);

      if (user?.role === 'CLIENT' || user?.role === 'ADMIN') {
        const subs = await apiFetch<PendingSubmission[]>('/submissions', {
          accessToken: token,
        });
        const bookedIds = new Set(
          data.items
            .filter((s) => s.status !== 'CANCELLED')
            .map((s) => s.submission?.id)
            .filter((id): id is string => Boolean(id)),
        );
        setPendingSubs(subs.filter((s) => s.status === 'ACCEPTED' && !bookedIds.has(s.id)));
      } else {
        setPendingSubs([]);
      }
      await refreshBadge();
    } finally {
      if (!opts?.silent) setLoading(false);
    }
  }, [refreshBadge, router]);

  const silentLoad = useCallback(() => load({ silent: true }), [load]);

  useEffect(() => {
    setRole(getStoredUser()?.role ?? null);
    load().catch((err: Error) => setError(err.message));
  }, [load]);

  useLivePoll(silentLoad, { intervalMs: 2500, enabled: true, key: 'rezerwacje' });

  useEffect(() => {
    if (loading || items.length === 0) return;
    void markSessionsSeen(items.map((s) => s.id));
  }, [loading, items, markSessionsSeen]);

  // Cały projekt w jednej karcie: dopóki którakolwiek sesja jest aktywna → Zaplanowane.
  // Anulowane nie wiszą na liście — znikają (slot wraca do umówienia w zgłoszeniu).
  const activeGroupsAll = useMemo(() => {
    return groupProjects(items)
      .map((g) => ({
        ...g,
        sessions: g.sessions.filter((s) => !isCancelledStatus(s.status)),
      }))
      .filter((g) => g.sessions.length > 0);
  }, [items]);
  const archiveGroups = useMemo(() => groupProjects(archiveItems), [archiveItems]);
  const plannedGroups = useMemo(
    () =>
      activeGroupsAll
        .map((g) => ({
          ...g,
          sessions: g.sessions.filter((s) => isPlannedStatus(s.status)),
        }))
        .filter((g) => g.sessions.length > 0),
    [activeGroupsAll],
  );
  const doneGroups = useMemo(
    () =>
      activeGroupsAll
        .map((g) => ({
          ...g,
          sessions: g.sessions.filter((s) => isDoneStatus(s.status)),
        }))
        .filter(
          (g) =>
            g.sessions.length > 0 &&
            !activeGroupsAll
              .find((x) => x.key === g.key)
              ?.sessions.some((s) => isPlannedStatus(s.status)),
        ),
    [activeGroupsAll],
  );
  const activeGroups =
    tab === 'planned' ? plannedGroups : tab === 'done' ? doneGroups : archiveGroups;
  const plannedCount = plannedGroups.length;
  const doneCount = doneGroups.length;
  const archiveCount = archiveGroups.length;

  async function act(id: string, action: 'cancel' | 'confirm' | 'complete' | 'reopen') {
    const token = getAccessToken();
    if (!token) return;
    setBusy(id);
    setError(null);
    try {
      await apiFetch(`/sessions/${id}/${action}`, {
        method: 'PATCH',
        accessToken: token,
      });
      await load();
      notifyLiveRefresh({ scope: 'sessions' });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Operacja nieudana');
    } finally {
      setBusy(null);
    }
  }

  async function removeSession(id: string, mode: 'archive' | 'hard') {
    const ok =
      mode === 'archive'
        ? confirm(
            'Usunąć sesję? Trafi do archiwum — stamtąd możesz ją przywrócić albo usunąć na zawsze.',
          )
        : confirm(
            'Trwale usunąć sesję z archiwum wraz z dokumentami i zadatkiem? Tej operacji nie cofniesz.',
          );
    if (!ok) return;
    const token = getAccessToken();
    if (!token) return;
    setBusy(id);
    setError(null);
    try {
      await apiFetch(`/sessions/${id}?mode=${mode}`, {
        method: 'DELETE',
        accessToken: token,
      });
      await load();
      notifyLiveRefresh({ scope: 'sessions' });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nie udało się usunąć sesji');
    } finally {
      setBusy(null);
    }
  }

  async function restoreSession(id: string) {
    const token = getAccessToken();
    if (!token) return;
    setBusy(id);
    setError(null);
    try {
      await apiFetch(`/sessions/${id}/restore`, {
        method: 'POST',
        accessToken: token,
        body: JSON.stringify({}),
      });
      await load();
      notifyLiveRefresh({ scope: 'sessions' });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nie udało się przywrócić sesji');
    } finally {
      setBusy(null);
    }
  }

  async function payDeposit(id: string) {
    const token = getAccessToken();
    if (!token) return;
    setBusy(id);
    setError(null);
    try {
      const res = await apiFetch<{ url: string }>('/sessions/' + id + '/deposit/checkout', {
        method: 'POST',
        accessToken: token,
      });
      if (!res.url) throw new Error('Brak adresu płatności');
      window.location.href = res.url;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nie udało się rozpocząć płatności');
      setBusy(null);
    }
  }

  const empty =
    !loading &&
    pendingSubs.length === 0 &&
    activeGroupsAll.length === 0 &&
    archiveGroups.length === 0;

  return (
    <main>
      <PageHero
        eyebrow="Terminy"
        title="Rezerwacje"
        description="Umów sesję po zaakceptowanej wycenie albo sprawdź już zaplanowane wizyty w studio."
        backHref="/zgloszenia"
        backLabel="← Zgłoszenia"
        actions={
          <>
            {pendingSubs.length > 0 ? (
              <a href="#do-umowienia" className="btn-on-dark no-underline">
                Do umówienia ({pendingSubs.length})
              </a>
            ) : null}
            <Link href="/zgloszenia" className="btn-ghost-on-dark no-underline">
              Moje zgłoszenia
            </Link>
          </>
        }
      />

      <div className="page-wide !pt-10">
        {depositFlash === 'success' ? (
          <div className="flash flash-success mb-6" role="status" aria-live="polite">
            <span className="flash-icon" aria-hidden>
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path
                  d="M2.75 7.25 5.5 10l5.75-6.5"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <div className="flash-body">
              <p className="flash-title">Zadatek opłacony</p>
              <p className="flash-text">
                Jednorazowy zadatek projektu przyjęty — sesje tego zgłoszenia powinny być już
                potwierdzone. Odśwież listę, jeśli status jeszcze się nie zmienił.
              </p>
            </div>
            <button
              type="button"
              className="flash-dismiss"
              aria-label="Zamknij powiadomienie"
              onClick={dismissDepositFlash}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden>
                <path
                  d="M2.5 2.5 9.5 9.5M9.5 2.5 2.5 9.5"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
        ) : null}

        {depositFlash === 'cancel' ? (
          <div className="flash flash-muted mb-6" role="status" aria-live="polite">
            <span className="flash-icon" aria-hidden>
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path
                  d="M3.5 7h7"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </svg>
            </span>
            <div className="flash-body">
              <p className="flash-title">Płatność anulowana</p>
              <p className="flash-text">
                Nic nie pobrano. Możesz opłacić zadatek ponownie, zanim minie czas rezerwacji.
              </p>
            </div>
            <button
              type="button"
              className="flash-dismiss"
              aria-label="Zamknij powiadomienie"
              onClick={dismissDepositFlash}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden>
                <path
                  d="M2.5 2.5 9.5 9.5M9.5 2.5 2.5 9.5"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
        ) : null}

        {error ? (
          <p className="alert mb-6" role="alert">
            {error}
          </p>
        ) : null}

        {loading ? <p className="lede">Ładowanie…</p> : null}

        {empty ? (
          <EmptyState
            title="Brak rezerwacji"
            description="Gdy zaakceptujesz wycenę, tu pojawi się termin do umówienia albo potwierdzona sesja."
            action={
              <Link href="/zgloszenia" className="btn-primary no-underline">
                Przejdź do zgłoszeń
              </Link>
            }
          />
        ) : null}

        {!loading && pendingSubs.length > 0 ? (
          <section id="do-umowienia" className="scroll-mt-24">
            <h2 className="section-title">Do umówienia</h2>
            <p className="mt-1 text-sm text-ink-muted">
              Wycena zaakceptowana — wybierz termin w zgłoszeniu.
            </p>
            <ul className="mt-5 flex flex-col gap-3">
              {pendingSubs.map((s) => {
                const needsAction = Boolean(
                  badge?.reservations.byId[`book:${s.id}`]?.actionRequired,
                );
                return (
                  <li
                    key={s.id}
                    className={`list-row flex flex-wrap items-center justify-between gap-3 ${
                      needsAction ? 'border-[#c62828]/35 bg-[#c62828]/[0.04]' : ''
                    }`}
                  >
                    <div>
                      <p className="flex items-center gap-2 font-display text-xl tracking-tight text-ink">
                        {needsAction ? (
                          <span className="list-dot" aria-label="Wymaga umówienia terminu" />
                        ) : null}
                        <span>
                          {s.style}
                          <span className="text-ink-faint"> · </span>
                          {s.bodyPart}
                        </span>
                      </p>
                      <p className="mt-1 text-xs text-ink-faint">
                        Do umówienia
                        {s.finalPricePln != null ? ` · ${s.finalPricePln} zł` : ''}
                      </p>
                    </div>
                    <Link href={`/zgloszenia/${s.id}`} className="btn-primary btn-sm no-underline">
                      Umów termin
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}

        {!loading && (activeGroupsAll.length > 0 || archiveGroups.length > 0) ? (
          <section className={pendingSubs.length > 0 ? 'mt-12' : 'mt-10'}>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="section-title">
                  {tab === 'planned'
                    ? 'Zaplanowane'
                    : tab === 'done'
                      ? 'Zakończone'
                      : 'Archiwum'}
                </h2>
                <p className="mt-1 text-sm text-ink-muted">
                  {tab === 'planned'
                    ? 'Projekty i terminy do zrobienia — wielosesyjne w jednej karcie.'
                    : tab === 'done'
                      ? 'Historia zakończonych, anulowanych i nieobecności.'
                      : 'Usunięte sesje — przywróć albo skasuj na zawsze.'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filtr rezerwacji">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'planned'}
                  className={`chip ${tab === 'planned' ? 'chip-active' : ''}`}
                  onClick={() => setTab('planned')}
                >
                  Zaplanowane
                  {plannedCount > 0 ? ` (${plannedCount})` : ''}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'done'}
                  className={`chip ${tab === 'done' ? 'chip-active' : ''}`}
                  onClick={() => setTab('done')}
                >
                  Zakończone
                  {doneCount > 0 ? ` (${doneCount})` : ''}
                </button>
                {role === 'ADMIN' ? (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'archive'}
                    className={`chip ${tab === 'archive' ? 'chip-active' : ''}`}
                    onClick={() => setTab('archive')}
                  >
                    Archiwum
                    {archiveCount > 0 ? ` (${archiveCount})` : ''}
                  </button>
                ) : null}
              </div>
            </div>

            {activeGroups.length === 0 ? (
              <p className="mt-8 text-sm text-ink-faint">
                {tab === 'planned'
                  ? 'Brak zaplanowanych sesji w tej chwili.'
                  : tab === 'done'
                    ? 'Brak zakończonych sesji.'
                    : 'Archiwum jest puste.'}
              </p>
            ) : (
              <ul className="mt-5 flex flex-col gap-4">
                {activeGroups.map((group) => {
                  const multi =
                    group.sessions.length > 1 ||
                    (group.plannedCount != null && group.plannedCount > 1);
                  const needsAttention = group.sessions.some(
                    (s) =>
                      badge?.reservations.byId[s.id]?.actionRequired ||
                      badge?.reservations.byId[s.id]?.unseen,
                  );
                  const first = group.sessions[0];
                  const artist =
                    first.artist?.artistProfile?.displayName ||
                    [first.artist?.firstName, first.artist?.lastName]
                      .filter(Boolean)
                      .join(' ') ||
                    '—';
                  const client =
                    [first.client?.firstName, first.client?.lastName]
                      .filter(Boolean)
                      .join(' ') ||
                    first.client?.email ||
                    '—';
                  const docsHost =
                    group.sessions.find((s) => s.showDocumentsPanel && s.documents?.length) ??
                    group.sessions.find((s) => s.documents?.length);
                  const docsActive = group.sessions.some(
                    (s) => s.status === 'CONFIRMED' || s.status === 'AWAITING_DEPOSIT',
                  );
                  const showDocs =
                    tab !== 'archive' &&
                    tab === 'planned' &&
                    docsHost &&
                    Boolean(docsHost.documents?.length) &&
                    (docsHost.showDocumentsPanel ?? true);

                  return (
                    <li
                      key={group.key}
                      className={`overflow-hidden rounded-soft border bg-paper-pure ${
                        needsAttention
                          ? 'border-[#c62828]/40 shadow-[inset_3px_0_0_0_#c62828]'
                          : 'border-paper-line'
                      } ${group.submissionId ? 'cursor-pointer transition hover:border-ink/25' : ''}`}
                      onClick={() => {
                        if (group.submissionId) {
                          router.push(`/zgloszenia/${group.submissionId}`);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (!group.submissionId) return;
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          router.push(`/zgloszenia/${group.submissionId}`);
                        }
                      }}
                      role={group.submissionId ? 'link' : undefined}
                      tabIndex={group.submissionId ? 0 : undefined}
                    >
                      <div className="border-b border-paper-line px-5 py-4 sm:px-6">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="flex flex-wrap items-center gap-2 font-display text-xl tracking-tight text-ink">
                              {needsAttention ? (
                                <span className="list-dot" aria-label="Wymaga działania" />
                              ) : null}
                              <span>
                                {group.style ?? SESSION_TYPE_LABELS[first.type]}
                                {group.bodyPart ? (
                                  <>
                                    <span className="text-ink-faint"> · </span>
                                    {group.bodyPart}
                                  </>
                                ) : null}
                              </span>
                              {multi ? (
                                <span className="rounded-soft border border-paper-line bg-paper-soft px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.08em] text-ink-muted">
                                  {group.plannedCount && group.plannedCount > 1
                                    ? `${group.sessions.length}/${group.plannedCount} sesji`
                                    : `${group.sessions.length} sesje`}
                                </span>
                              ) : null}
                            </p>
                            <p className="mt-1 text-xs text-ink-faint">
                              {role === 'CLIENT' ? `Artysta: ${artist}` : `Klient: ${client}`}
                            </p>
                            {multi ? (
                              <div className="mt-3 flex flex-wrap gap-2">
                                {group.sessions.map((s) => {
                                  const tone = sessionTone(s.sessionIndex);
                                  return (
                                    <span
                                      key={`chip-${s.id}`}
                                      className={`inline-flex items-center gap-1.5 rounded-soft px-2.5 py-1 text-xs font-medium ${tone.soft}`}
                                    >
                                      <span
                                        className={`h-1.5 w-1.5 rounded-full ${tone.bar}`}
                                        aria-hidden
                                      />
                                      Sesja {s.sessionIndex}
                                      <span className="opacity-70">·</span>
                                      {formatDay(s.startsAt)}
                                    </span>
                                  );
                                })}
                              </div>
                            ) : null}
                          </div>
                          {group.submissionId ? (
                            <span className="btn-ghost btn-sm pointer-events-none opacity-80">
                              Otwórz →
                            </span>
                          ) : null}
                        </div>
                      </div>

                      {(() => {
                        const sessionsList = (
                      <ul
                        className={
                          multi
                            ? 'flex flex-col gap-2 px-4 pb-3 pt-1 sm:px-5 sm:pb-4'
                            : 'divide-y divide-paper-line'
                        }
                      >
                        {group.sessions.map((s) => {
                          const tone = sessionTone(s.sessionIndex);
                          const strong = s.status === 'CONFIRMED' || s.status === 'COMPLETED';
                          const sessionNeeds = Boolean(
                            badge?.reservations.byId[s.id]?.actionRequired ||
                              badge?.reservations.byId[s.id]?.unseen,
                          );

                          return (
                            <li
                              key={s.id}
                              className={
                                multi
                                  ? 'relative overflow-hidden rounded-soft border border-paper-line bg-paper-soft/50'
                                  : 'relative'
                              }
                            >
                              {multi ? (
                                <span
                                  className={`absolute bottom-0 left-0 top-0 w-1 ${tone.bar}`}
                                  aria-hidden
                                />
                              ) : null}
                              <div
                                className={`flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-start sm:justify-between sm:px-6 ${
                                  multi ? 'pl-5 sm:pl-6' : ''
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    {multi ? (
                                      <span
                                        className={`inline-flex rounded-soft px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.08em] ${tone.chip}`}
                                      >
                                        Sesja {s.sessionIndex}
                                        {group.plannedCount && group.plannedCount > 1
                                          ? ` / ${group.plannedCount}`
                                          : ''}
                                      </span>
                                    ) : (
                                      <p className="flex items-center gap-2 font-display text-lg tracking-tight text-ink">
                                        {sessionNeeds ? (
                                          <span className="list-dot" aria-label="Wymaga działania" />
                                        ) : null}
                                        <span>{SESSION_TYPE_LABELS[s.type]}</span>
                                      </p>
                                    )}
                                    <span
                                      className={`status-pill ${strong ? 'status-pill-strong' : ''}`}
                                    >
                                      {SESSION_STATUS_LABELS[s.status]}
                                    </span>
                                  </div>
                                  <p className="mt-2 text-sm text-ink">
                                    {multi ? (
                                      <span
                                        className={`inline-flex rounded-soft px-2 py-0.5 font-medium ${tone.soft}`}
                                      >
                                        {formatDay(s.startsAt)} ·{' '}
                                        {formatTimeRange(s.startsAt, s.endsAt)}
                                      </span>
                                    ) : (
                                      <>
                                        {formatDay(s.startsAt)} ·{' '}
                                        {formatTimeRange(s.startsAt, s.endsAt)}
                                      </>
                                    )}
                                  </p>
                                  {s.status === 'AWAITING_DEPOSIT' && s.depositAmountPln != null ? (
                                    <p className="mt-2 text-sm text-ink">
                                      Zadatek: <strong>{s.depositAmountPln} zł</strong>
                                      {s.depositExpiresAt
                                        ? ` · wpłać do ${new Date(s.depositExpiresAt).toLocaleString('pl-PL')}`
                                        : ''}
                                      {s.depositStatus
                                        ? ` · ${DEPOSIT_PAYMENT_STATUS_LABELS[s.depositStatus]}`
                                        : ''}
                                    </p>
                                  ) : null}
                                  {s.status === 'CONFIRMED' && s.depositPaidAt ? (
                                    <p className="mt-2 text-xs text-ink-faint">
                                      Zadatek opłacony{' '}
                                      {new Date(s.depositPaidAt).toLocaleString('pl-PL')}
                                    </p>
                                  ) : null}
                                  {(s.canReschedule || s.canCancel) && group.submissionId ? (
                                    <p className="mt-2 text-xs text-ink-muted">
                                      Zmiana terminu i anulowanie — otwórz projekt (Rezerwacja
                                      terminu).
                                    </p>
                                  ) : null}
                                </div>
                                {s.canPayDeposit ||
                                s.canReopen ||
                                s.canArchive ||
                                s.canDelete ||
                                s.canRestore ||
                                s.canComplete ||
                                s.canConfirmManual ? (
                                  <div
                                    className="flex flex-wrap gap-2"
                                    onClick={(e) => e.stopPropagation()}
                                    onKeyDown={(e) => e.stopPropagation()}
                                  >
                                    {s.canPayDeposit ? (
                                      <button
                                        type="button"
                                        disabled={busy === s.id}
                                        onClick={() => void payDeposit(s.id)}
                                        className="btn-primary btn-sm"
                                      >
                                        {busy === s.id ? 'Przekierowuję…' : 'Zapłać zadatek'}
                                      </button>
                                    ) : null}
                                    {s.canConfirmManual ? (
                                      <button
                                        type="button"
                                        disabled={busy === s.id}
                                        onClick={() => void act(s.id, 'confirm')}
                                        className="btn-ghost btn-sm"
                                        title="Potwierdź rezerwację bez płatności online"
                                      >
                                        Potwierdź ręcznie
                                      </button>
                                    ) : null}
                                    {s.canComplete ? (
                                      <button
                                        type="button"
                                        disabled={busy === s.id}
                                        onClick={() => void act(s.id, 'complete')}
                                        className="btn-ghost btn-sm"
                                      >
                                        Zakończ
                                      </button>
                                    ) : null}
                                    {s.canReopen ? (
                                      <button
                                        type="button"
                                        disabled={busy === s.id}
                                        onClick={() => void act(s.id, 'reopen')}
                                        className="btn-ghost btn-sm"
                                      >
                                        Przywróć status
                                      </button>
                                    ) : null}
                                    {s.canRestore ? (
                                      <button
                                        type="button"
                                        disabled={busy === s.id}
                                        onClick={() => void restoreSession(s.id)}
                                        className="btn-ghost btn-sm"
                                      >
                                        Przywróć z archiwum
                                      </button>
                                    ) : null}
                                    {s.canArchive ? (
                                      <button
                                        type="button"
                                        disabled={busy === s.id}
                                        onClick={() => void removeSession(s.id, 'archive')}
                                        className="btn-danger text-xs"
                                      >
                                        Usuń
                                      </button>
                                    ) : null}
                                    {s.canDelete ? (
                                      <button
                                        type="button"
                                        disabled={busy === s.id}
                                        onClick={() => void removeSession(s.id, 'hard')}
                                        className="btn-danger text-xs"
                                      >
                                        Na zawsze
                                      </button>
                                    ) : null}
                                  </div>
                                ) : null}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                        );

                        if (!multi) return sessionsList;
                        return (
                          <CollapsibleSessions
                            count={group.sessions.length}
                            defaultOpen={needsAttention || tab === 'planned'}
                          >
                            {sessionsList}
                          </CollapsibleSessions>
                        );
                      })()}

                      {showDocs && docsHost ? (
                        <div
                          className="border-t border-paper-line bg-paper-soft/55 px-5 py-3.5 sm:px-6 sm:py-4"
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => e.stopPropagation()}
                        >
                          <SessionDocumentsPanel
                            sessionId={docsHost.documentsOwnerSessionId ?? docsHost.id}
                            documents={docsHost.documents!}
                            role={role}
                            scope={docsHost.documentsScope ?? 'session'}
                            highlight={docsActive}
                            editable={docsActive}
                            defaultOpen={docsActive && !(docsHost.documentsComplete ?? false)}
                            onChanged={async () => {
                              await load({ silent: true });
                              await refreshBadge();
                              notifyLiveRefresh({ scope: 'documents' });
                            }}
                          />
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ) : null}
      </div>
    </main>
  );
}

export default function ReservationsPage() {
  return (
    <Suspense
      fallback={
        <main className="page-wide">
          <p className="lede">Ładowanie…</p>
        </main>
      }
    >
      <ReservationsContent />
    </Suspense>
  );
}
