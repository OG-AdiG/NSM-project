'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { PageHero } from '@/components/page-hero';
import {
  StudioWeekCalendar,
  addDays,
  startOfWeek,
  type CalSession,
} from '@/components/studio-week-calendar';
import { apiFetch, ApiError } from '@/lib/api';
import { getAccessToken, getStoredUser } from '@/lib/auth-storage';

type ArtistOpt = {
  id: string;
  email: string;
  artistProfile: { displayName: string; active: boolean } | null;
};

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
        description="Tydzień pracy całego studia — filtruj artystę i skacz między tygodniami."
        backHref="/admin"
        backLabel="← Administracja"
        actions={
          <Link href="/grafik" className="btn-ghost-on-dark no-underline">
            Grafik artystów
          </Link>
        }
      />

      <div className="page-wide !pt-10">
        <StudioWeekCalendar
          weekStart={weekStart}
          onWeekStartChange={setWeekStart}
          sessions={sessions}
          loading={loading}
          error={error}
          showArtist={!artistId}
          emptyAction={() => {
            setArtistId('');
            setWeekStart(startOfWeek(new Date()));
          }}
          toolbar={
            <div>
              <p className="mb-2 text-xs font-medium uppercase tracking-[0.12em] text-ink-faint">
                Artysta
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={`chip ${artistId === '' ? 'chip-active' : ''}`}
                  onClick={() => setArtistId('')}
                >
                  Wszyscy
                </button>
                {artists.map((a) => {
                  const label = a.artistProfile?.displayName || a.email;
                  const inactive = a.artistProfile && !a.artistProfile.active;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      className={`chip ${artistId === a.id ? 'chip-active' : ''}`}
                      onClick={() => setArtistId(a.id)}
                    >
                      {label}
                      {inactive ? ' · off' : ''}
                    </button>
                  );
                })}
              </div>
            </div>
          }
        />
      </div>
    </main>
  );
}
