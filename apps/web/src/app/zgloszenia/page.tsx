'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, type MouseEvent } from 'react';
import {
  SUBMISSION_STATUS_LABELS,
  SUBMISSION_STATUSES,
  SubmissionStatus,
} from '@nsm/shared';
import { useAuth } from '@/components/auth-provider';
import { EmptyState } from '@/components/empty-state';
import { useNotifications } from '@/components/notifications-provider';
import { PageHero } from '@/components/page-hero';
import { apiFetch, ApiError } from '@/lib/api';
import { getAccessToken, StoredUser } from '@/lib/auth-storage';
import { notifyLiveRefresh, useLivePoll } from '@/lib/live-refresh';

type SubmissionListItem = {
  id: string;
  bodyPart: string;
  style: string;
  status: SubmissionStatus;
  createdAt: string;
  estimateMinPln: number | null;
  estimateMaxPln: number | null;
  finalPricePln: number | null;
  preferredArtistId: string | null;
  canHardDelete?: boolean;
  canArchive?: boolean;
  preferredArtist?: {
    artistProfile?: { displayName: string } | null;
    firstName: string | null;
    lastName: string | null;
  } | null;
  client?: {
    firstName: string | null;
    lastName: string | null;
    email: string;
  } | null;
};

type HubAction = {
  href: string;
  title: string;
  description: string;
  primary?: boolean;
};

function hubActions(role: StoredUser['role']): HubAction[] {
  if (role === 'ARTIST') {
    return [
      {
        href: '#lista',
        title: 'Moje zgłoszenia',
        description: 'Przeglądaj przypisane zapytania i odpowiadaj na wyceny.',
        primary: true,
      },
      {
        href: '/rezerwacje',
        title: 'Rezerwacje',
        description: 'Nadchodzące sesje i statusy terminów.',
      },
      {
        href: '/kalendarz',
        title: 'Kalendarz',
        description: 'Tygodniowy podgląd sesji — ile i kiedy w danym dniu.',
      },
      {
        href: '/grafik',
        title: 'Grafik',
        description: 'Godziny pracy i nieobecności.',
      },
    ];
  }

  if (role === 'ADMIN') {
    return [
      {
        href: '/zgloszenie',
        title: 'Nowe zgłoszenie',
        description: 'Utwórz zgłoszenie w imieniu klienta.',
        primary: true,
      },
      {
        href: '#lista',
        title: 'Wszystkie zgłoszenia',
        description: 'Kolejka studia — statusy, przypisania, archiwum.',
      },
      {
        href: '/rezerwacje',
        title: 'Rezerwacje',
        description: 'Sesje do potwierdzenia i terminy w studio.',
      },
    ];
  }

  return [
    {
      href: '/zgloszenie',
      title: 'Nowe zgłoszenie',
      description: 'Opisz motyw, dołącz referencje i wybierz termin.',
      primary: true,
    },
    {
      href: '#lista',
      title: 'Moje zgłoszenia',
      description: 'Statusy, wyceny i wiadomości od artysty.',
    },
    {
      href: '/rezerwacje',
      title: 'Rezerwacje',
      description: 'Umówione sesje i terminy do potwierdzenia.',
    },
  ];
}

function listTitle(role: StoredUser['role'] | undefined, unassigned: boolean, archived: boolean) {
  if (archived) return 'Archiwum';
  if (unassigned) return 'Bez artysty';
  if (role === 'ARTIST') return 'Przypisane zgłoszenia';
  if (role === 'ADMIN') return 'Wszystkie zgłoszenia';
  return 'Moje zgłoszenia';
}

function formatPrice(item: SubmissionListItem) {
  if (item.finalPricePln != null) return `${item.finalPricePln} zł`;
  if (item.estimateMinPln != null && item.estimateMaxPln != null) {
    return `ok. ${item.estimateMinPln}–${item.estimateMaxPln} zł`;
  }
  return null;
}

function sideLabel(item: SubmissionListItem, role: StoredUser['role'] | undefined) {
  if (role === 'ARTIST' || role === 'ADMIN') {
    return (
      [item.client?.firstName, item.client?.lastName].filter(Boolean).join(' ') ||
      item.client?.email ||
      null
    );
  }
  return (
    item.preferredArtist?.artistProfile?.displayName ||
    [item.preferredArtist?.firstName, item.preferredArtist?.lastName].filter(Boolean).join(' ') ||
    null
  );
}

export default function SubmissionsHubPage() {
  const router = useRouter();
  const { ready, isAuthenticated, user } = useAuth();
  const { badge } = useNotifications();
  const [items, setItems] = useState<SubmissionListItem[]>([]);
  const [statusFilter, setStatusFilter] = useState<SubmissionStatus | 'ALL'>('ALL');
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  const [archived, setArchived] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingBook, setPendingBook] = useState(0);

  const load = useCallback(async (opts?: { silent?: boolean }) => {
    const token = getAccessToken();
    if (!token) {
      router.replace('/logowanie');
      return;
    }
    if (!opts?.silent) {
      setLoading(true);
      setError(null);
    }
    const params = new URLSearchParams();
    if (unassignedOnly) params.set('unassigned', '1');
    if (archived) params.set('archived', '1');
    const qs = params.toString();
    try {
      const [data, sessions] = await Promise.all([
        apiFetch<SubmissionListItem[]>(`/submissions${qs ? `?${qs}` : ''}`, {
          accessToken: token,
        }),
        apiFetch<{
          items: Array<{ status: string; submission?: { id: string } | null }>;
        }>('/sessions?pageSize=100', { accessToken: token }).catch(() => ({ items: [] })),
      ]);
      setItems(data);
      const booked = new Set(
        sessions.items
          .filter((s) => s.status !== 'CANCELLED')
          .map((s) => s.submission?.id)
          .filter((id): id is string => Boolean(id)),
      );
      setPendingBook(data.filter((s) => s.status === 'ACCEPTED' && !booked.has(s.id)).length);
    } catch (err) {
      if (!opts?.silent) {
        setError(err instanceof Error ? err.message : 'Błąd ładowania');
      }
    } finally {
      if (!opts?.silent) setLoading(false);
    }
  }, [archived, router, unassignedOnly]);

  const silentLoad = useCallback(() => load({ silent: true }), [load]);

  useEffect(() => {
    if (!ready) return;
    if (!isAuthenticated) {
      router.replace('/logowanie');
      return;
    }
    void load();
  }, [ready, isAuthenticated, load, router]);

  useLivePoll(silentLoad, {
    intervalMs: 3000,
    enabled: ready && isAuthenticated,
    key: `${archived}-${unassignedOnly}`,
  });

  const filtered = useMemo(
    () => (statusFilter === 'ALL' ? items : items.filter((i) => i.status === statusFilter)),
    [items, statusFilter],
  );

  async function onRemove(id: string, mode: 'hard' | 'archive', e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const ok =
      mode === 'archive'
        ? confirm(
            'Usunąć zgłoszenie? Trafi do archiwum — stamtąd możesz je przywrócić albo usunąć na zawsze.',
          )
        : confirm('Trwale usunąć zgłoszenie z archiwum wraz ze zdjęciami? Tej operacji nie cofniesz.');
    if (!ok) return;
    const token = getAccessToken();
    if (!token) return;
    setBusyId(id);
    setError(null);
    try {
      await apiFetch(`/submissions/${id}?mode=${mode}`, {
        method: 'DELETE',
        accessToken: token,
      });
      setItems((prev) => prev.filter((i) => i.id !== id));
      notifyLiveRefresh({ scope: 'submission' });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nie udało się wykonać operacji');
    } finally {
      setBusyId(null);
    }
  }

  const canCreate = user?.role === 'CLIENT' || user?.role === 'ADMIN';
  const isAdmin = user?.role === 'ADMIN';
  const displayName =
    [user?.firstName, user?.lastName].filter(Boolean).join(' ') ||
    user?.email?.split('@')[0] ||
    '…';
  const actions = user ? hubActions(user.role) : [];
  const primary = actions.find((a) => a.primary) ?? actions[0];
  const secondary = actions.filter((a) => a !== primary);

  if (!ready || !isAuthenticated) {
    return (
      <main className="page-wide">
        <p className="lede">Ładowanie…</p>
      </main>
    );
  }

  return (
    <main>
      <PageHero
        eyebrow="Studio"
        title={`Cześć, ${displayName}`}
        description="Zgłoszenia, wyceny i terminy — wszystko, czego potrzebujesz do projektu w studio."
        actions={
          <>
            {canCreate ? (
              <Link href="/zgloszenie" className="btn-on-dark no-underline">
                Nowe zgłoszenie
              </Link>
            ) : null}
            <Link href="/rezerwacje" className="btn-ghost-on-dark no-underline">
              Rezerwacje
              {pendingBook > 0 ? ` (${pendingBook})` : ''}
            </Link>
          </>
        }
      />

      <div className="page-wide !pt-10">
      {pendingBook > 0 ? (
        <div className="mb-10 flex flex-col items-stretch gap-3 border border-ink bg-ink px-4 py-4 text-white sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div>
            <p className="text-sm font-medium">
              {pendingBook === 1
                ? 'Masz 1 zgłoszenie do umówienia'
                : `Masz ${pendingBook} zgłoszenia do umówienia`}
            </p>
            <p className="mt-1 text-sm text-white/65">Wycena zaakceptowana — wybierz termin sesji.</p>
          </div>
          <Link
            href="/rezerwacje"
            className="btn w-full justify-center border border-white bg-white text-ink hover:border-white/90 hover:bg-white/90 sm:w-auto"
          >
            Umów termin
          </Link>
        </div>
      ) : null}

      <section>
        <h2 className="section-title">Co chcesz zrobić?</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {primary ? (
            <Link
              href={primary.href}
              className="flex flex-col gap-2 rounded-soft border border-ink bg-ink px-5 py-5 text-white no-underline transition hover:bg-ink-soft sm:col-span-1"
            >
              <span className="text-sm font-medium">{primary.title}</span>
              <span className="text-sm leading-relaxed text-white/65">{primary.description}</span>
            </Link>
          ) : null}
          {secondary.map((action) => (
            <Link
              key={action.title}
              href={action.href}
              className="section-card flex flex-col gap-2 no-underline transition hover:border-ink/30"
            >
              <span className="text-sm font-medium text-ink">{action.title}</span>
              <span className="text-sm leading-relaxed text-ink-muted">{action.description}</span>
            </Link>
          ))}
        </div>
      </section>

      <section id="lista" className="mt-12 scroll-mt-24">
        <div className="overflow-hidden border border-paper-line bg-paper-pure">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-paper-line px-5 py-4 sm:px-6">
            <div className="min-w-0">
              <h2 className="font-display text-2xl tracking-tight text-ink sm:text-[1.75rem]">
                {listTitle(user?.role, unassignedOnly, archived)}
              </h2>
              <p className="mt-0.5 text-sm text-ink-muted">
                {loading ? 'Ładowanie…' : `${filtered.length} ${filtered.length === 1 ? 'zgłoszenie' : 'zgłoszeń'}`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isAdmin ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setUnassignedOnly(false);
                      setArchived(false);
                    }}
                    className={`chip ${!unassignedOnly && !archived ? 'chip-active' : ''}`}
                  >
                    Aktywne
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUnassignedOnly(true);
                      setArchived(false);
                    }}
                    className={`chip ${unassignedOnly && !archived ? 'chip-active' : ''}`}
                  >
                    Bez artysty
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUnassignedOnly(false);
                      setArchived(true);
                    }}
                    className={`chip ${archived ? 'chip-active' : ''}`}
                  >
                    Archiwum
                  </button>
                </>
              ) : null}
              <label className="flex items-center gap-2 text-sm text-ink-muted">
                <span className="sr-only sm:not-sr-only sm:inline">Status</span>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as SubmissionStatus | 'ALL')}
                  className="field-input !w-auto min-w-[9.5rem] py-1.5"
                >
                  <option value="ALL">Wszystkie ({items.length})</option>
                  {SUBMISSION_STATUSES.map((s) => {
                    const count = items.filter((i) => i.status === s).length;
                    if (!count) return null;
                    return (
                      <option key={s} value={s}>
                        {SUBMISSION_STATUS_LABELS[s]} ({count})
                      </option>
                    );
                  })}
                </select>
              </label>
              {canCreate && !archived ? (
                <Link href="/zgloszenie" className="btn-primary btn-sm">
                  Nowe zgłoszenie
                </Link>
              ) : null}
            </div>
          </div>

          {error ? (
            <p className="alert m-5" role="alert">
              {error}
            </p>
          ) : null}

          {!loading && !error && filtered.length === 0 ? (
            <div className="p-5 sm:p-6">
              <EmptyState
                title="Brak zgłoszeń"
                description={
                  canCreate
                    ? 'Wyślij pierwsze zgłoszenie — pojawi się na tej liście.'
                    : 'W tym widoku nie ma nic do pokazania.'
                }
                action={
                  canCreate && !archived ? (
                    <Link href="/zgloszenie" className="btn-primary no-underline">
                      Nowe zgłoszenie
                    </Link>
                  ) : null
                }
              />
            </div>
          ) : null}

          {!loading && filtered.length > 0 ? (
            <ul>
              {filtered.map((item, index) => {
                const price = formatPrice(item);
                const who = sideLabel(item, user?.role);
                const date = new Date(item.createdAt).toLocaleDateString('pl-PL', {
                  day: 'numeric',
                  month: 'short',
                });

                const subBadge = badge?.submissions.byId[item.id];
                const needsAttention = Boolean(
                  subBadge?.unread || subBadge?.actionRequired,
                );

                return (
                  <li
                    key={item.id}
                    className={`${index > 0 ? 'border-t border-paper-line' : ''} ${
                      needsAttention ? 'bg-[#c62828]/[0.04]' : ''
                    }`}
                  >
                    <Link
                      href={`/zgloszenia/${item.id}`}
                      className={`group relative grid grid-cols-[minmax(0,1fr)_8.5rem] items-center gap-x-3 gap-y-2 px-5 py-4 no-underline transition hover:bg-paper-soft sm:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_auto_1.25rem] sm:gap-x-4 sm:px-6 sm:py-5 ${
                        needsAttention ? 'shadow-[inset_3px_0_0_0_#c62828]' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="flex items-center gap-2 truncate font-display text-xl tracking-tight text-ink transition group-hover:opacity-75">
                          {needsAttention ? (
                            <span
                              className="list-dot"
                              aria-label={
                                subBadge?.unread
                                  ? 'Nieprzeczytane wiadomości'
                                  : 'Wymaga działania'
                              }
                            />
                          ) : null}
                          <span className="truncate">{item.style}</span>
                        </p>
                        <p className="mt-0.5 truncate text-sm text-ink-muted">{item.bodyPart}</p>
                      </div>

                      <div className="hidden min-w-0 text-sm text-ink-muted sm:block">
                        <p className="truncate">
                          {date}
                          {who ? ` · ${who}` : ''}
                        </p>
                        <p className="mt-0.5 truncate text-ink">
                          {price ?? 'Bez wyceny'}
                          {!item.preferredArtistId && isAdmin ? ' · bez artysty' : ''}
                        </p>
                      </div>

                      <div className="flex w-[8.5rem] shrink-0 items-center justify-end gap-2 sm:w-auto lg:w-[15.5rem]">
                        <span
                          className={`status-pill !box-border w-[8.5rem] shrink-0 justify-center truncate text-center ${
                            item.status === 'ACCEPTED' || item.status === 'QUOTED'
                              ? 'status-pill-strong'
                              : ''
                          }`}
                        >
                          {SUBMISSION_STATUS_LABELS[item.status]}
                        </span>
                        <div className="hidden w-[6.5rem] shrink-0 items-center justify-end gap-2 lg:flex">
                          {!archived && item.canArchive ? (
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={(e) => void onRemove(item.id, 'archive', e)}
                              className="btn-danger text-xs"
                            >
                              Usuń
                            </button>
                          ) : null}
                          {archived && item.canHardDelete ? (
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={(e) => void onRemove(item.id, 'hard', e)}
                              className="btn-danger text-xs"
                            >
                              Na zawsze
                            </button>
                          ) : null}
                        </div>
                      </div>

                      <span
                        aria-hidden
                        className="hidden text-right text-ink-faint transition group-hover:text-ink sm:block"
                      >
                        →
                      </span>

                      <p className="col-span-2 truncate text-xs text-ink-faint sm:hidden">
                        {date}
                        {who ? ` · ${who}` : ''}
                        {price ? ` · ${price}` : ''}
                      </p>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      </section>
      </div>
    </main>
  );
}
