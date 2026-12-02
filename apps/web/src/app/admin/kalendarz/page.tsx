'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  SESSION_STATUS_LABELS,
  SESSION_TYPE_LABELS,
  SessionStatus,
  SessionType,
} from '@nsm/shared';
import { PageHero } from '@/components/page-hero';
import { apiFetch, ApiError } from '@/lib/api';
import { getAccessToken, getStoredUser } from '@/lib/auth-storage';

type ArtistOpt = {
  id: string;
  email: string;
  artistProfile: { displayName: string; active: boolean } | null;
};

type CalSession = {
  id: string;
  artistId: string;
  startsAt: string;
  endsAt: string;
  status: SessionStatus;
  type: SessionType;
  sessionIndex: number;
  artist?: {
    artistProfile?: { displayName: string } | null;
    firstName: string | null;
    lastName: string | null;
  };
  client?: { firstName: string | null; lastName: string | null; email: string };
  submission?: { id: string; style: string; bodyPart: string } | null;
};

function startOfWeek(d: Date) {
  const x = new Date(d);
  const day = (x.getDay() + 6) % 7; // mon=0
  x.setDate(x.getDate() - day);
  x.setHours(0, 0, 0, 0);
  return x;
}

function addDays(d: Date, n: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

function toInputDate(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function AdminCalendarPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [artists, setArtists] = useState<ArtistOpt[]>([]);
  const [artistId, setArtistId] = useState('');
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const [sessions, setSessions] = useState<CalSession[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const range = useMemo(() => {
    const from = weekStart;
    const to = addDays(weekStart, 7);
    return { from: from.toISOString(), to: to.toISOString() };
  }, [weekStart]);

  const days = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
    [weekStart],
  );

  const load = useCallback(async () => {
    const token = getAccessToken();
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const q = new URLSearchParams({
        from: range.from,
        to: range.to,
      });
      if (artistId) q.set('artistId', artistId);
      const res = await apiFetch<{ sessions: CalSession[] }>(
        `/admin/calendar?${q.toString()}`,
        { accessToken: token },
      );
      setSessions(res.sessions);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nie udało się wczytać kalendarza');
    } finally {
      setLoading(false);
    }
  }, [artistId, range.from, range.to]);

  useEffect(() => {
    const token = getAccessToken();
    const user = getStoredUser();
    if (!token || user?.role !== 'ADMIN') {
      router.replace(token ? '/zgloszenia' : '/logowanie');
      return;
    }
    setReady(true);
    apiFetch<ArtistOpt[]>('/admin/artists', { accessToken: token })
      .then(setArtists)
      .catch(() => setArtists([]));
  }, [router]);

  useEffect(() => {
    if (!ready) return;
    void load();
  }, [load, ready]);

  if (!ready) {
    return (
      <main className="page-wide">
        <p className="lede">Ładowanie…</p>
      </main>
    );
  }

  return (
    <main>
      <PageHero
        eyebrow="Admin"
        title="Kalendarz studia"
        description="Podgląd sesji wszystkich artystów — filtruj po osobie i przeglądaj tydzień."
        backHref="/admin"
        backLabel="← Panel admina"
      />
      <div className="page-wide !pt-10">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Artysta</span>
            <select
              value={artistId}
              onChange={(e) => setArtistId(e.target.value)}
              className="field-input min-w-[12rem]"
            >
              <option value="">Wszyscy</option>
              {artists.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.artistProfile?.displayName || a.email}
                  {a.artistProfile && !a.artistProfile.active ? ' (nieaktywny)' : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Tydzień od</span>
            <input
              type="date"
              value={toInputDate(weekStart)}
              onChange={(e) => setWeekStart(startOfWeek(new Date(`${e.target.value}T12:00:00`)))}
              className="field-input"
            />
          </label>
          <button
            type="button"
            className="btn-text text-xs"
            onClick={() => setWeekStart(addDays(weekStart, -7))}
          >
            ← Poprzedni
          </button>
          <button
            type="button"
            className="btn-text text-xs"
            onClick={() => setWeekStart(startOfWeek(new Date()))}
          >
            Dziś
          </button>
          <button
            type="button"
            className="btn-text text-xs"
            onClick={() => setWeekStart(addDays(weekStart, 7))}
          >
            Następny →
          </button>
        </div>

        {error ? (
          <p className="alert mt-4" role="alert">
            {error}
          </p>
        ) : null}
        {loading ? <p className="mt-4 text-sm text-ink-faint">Ładowanie…</p> : null}

        <div className="mt-6 grid gap-4 lg:grid-cols-7">
          {days.map((day) => {
            const dayStart = new Date(day);
            dayStart.setHours(0, 0, 0, 0);
            const dayEnd = addDays(dayStart, 1);
            const daySessions = sessions.filter((s) => {
              const t = new Date(s.startsAt).getTime();
              return t >= dayStart.getTime() && t < dayEnd.getTime();
            });
            return (
              <div key={day.toISOString()} className="border border-paper-line px-3 py-3">
                <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">
                  {day.toLocaleDateString('pl-PL', { weekday: 'short', day: 'numeric', month: 'short' })}
                </p>
                <ul className="mt-2 space-y-2">
                  {daySessions.length === 0 ? (
                    <li className="text-xs text-ink-faint">—</li>
                  ) : (
                    daySessions.map((s) => {
                      const artistName =
                        s.artist?.artistProfile?.displayName ||
                        [s.artist?.firstName, s.artist?.lastName].filter(Boolean).join(' ') ||
                        '—';
                      const clientName =
                        [s.client?.firstName, s.client?.lastName].filter(Boolean).join(' ') ||
                        s.client?.email ||
                        '—';
                      return (
                        <li key={s.id} className="border-t border-paper-line pt-2 text-xs">
                          <p className="font-medium text-ink">
                            {new Date(s.startsAt).toLocaleTimeString('pl-PL', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}{' '}
                            · {SESSION_TYPE_LABELS[s.type]}
                          </p>
                          <p className="text-ink-muted">{artistName}</p>
                          <p className="text-ink-faint">{clientName}</p>
                          <p className="mt-0.5">{SESSION_STATUS_LABELS[s.status]}</p>
                          {s.submission ? (
                            <Link
                              href={`/zgloszenia/${s.submission.id}`}
                              className="link mt-1 inline-block"
                            >
                              Zgłoszenie
                            </Link>
                          ) : null}
                        </li>
                      );
                    })
                  )}
                </ul>
              </div>
            );
          })}
        </div>

        <p className="mt-4 text-xs text-ink-faint">
          Widocznych sesji w tygodniu: {sessions.length} (bez anulowanych)
        </p>
      </div>
    </main>
  );
}
