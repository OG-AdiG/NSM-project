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

export default function ArtistCalendarPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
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
      const res = await apiFetch<{ sessions: CalSession[] }>(
        `/sessions/calendar?${q.toString()}`,
        { accessToken: token },
      );
      setSessions(res.sessions);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nie udało się wczytać kalendarza');
    } finally {
      setLoading(false);
    }
  }, [range.from, range.to]);

  useEffect(() => {
    const token = getAccessToken();
    const user = getStoredUser();
    if (!token || (user?.role !== 'ARTIST' && user?.role !== 'ADMIN')) {
      router.replace(token ? '/zgloszenia' : '/logowanie');
      return;
    }
    if (user.role === 'ADMIN') {
      router.replace('/admin/kalendarz');
      return;
    }
    setReady(true);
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
        eyebrow="Artysta"
        title="Mój kalendarz"
        description="Podgląd sesji w tygodniu — ile i kiedy masz w danym dniu."
        backHref="/zgloszenia"
        backLabel="← Zgłoszenia"
        actions={
          <Link href="/grafik" className="btn-ghost-on-dark no-underline">
            Edytuj grafik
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
          showArtist={false}
          emptyAction={() => setWeekStart(startOfWeek(new Date()))}
        />
      </div>
    </main>
  );
}
