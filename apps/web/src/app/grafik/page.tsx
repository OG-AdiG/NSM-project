'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { FormEvent, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { WEEKDAY_LABELS } from '@nsm/shared';
import { EmptyState } from '@/components/empty-state';
import { PageHero } from '@/components/page-hero';
import { UiSwitch } from '@/components/ui-switch';
import { apiFetch, ApiError } from '@/lib/api';
import { getAccessToken, getStoredUser, StoredUser } from '@/lib/auth-storage';

type Slot = { id?: string; weekday: number; startMin: number; endMin: number };
type Absence = { id: string; startsAt: string; endsAt: string; reason: string | null };
type ArtistOption = { userId: string; displayName: string };

function minToTime(m: number) {
  const h = Math.floor(m / 60);
  const min = m % 60;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

function timeToMin(t: string) {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

const DEFAULT_START = 600;
const DEFAULT_END = 1080;

function GrafikInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryArtistId = searchParams.get('artistId');

  const [user, setUser] = useState<StoredUser | null>(null);
  const [artists, setArtists] = useState<ArtistOption[]>([]);
  const [artistId, setArtistId] = useState<string | null>(null);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [absences, setAbsences] = useState<Absence[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [savePending, setSavePending] = useState(false);
  const [absPending, setAbsPending] = useState(false);
  const [access, setAccess] = useState<'loading' | 'allowed' | 'denied'>('loading');
  const [savedFlash, setSavedFlash] = useState(false);

  const [absStart, setAbsStart] = useState('');
  const [absEnd, setAbsEnd] = useState('');
  const [absReason, setAbsReason] = useState('');

  const isAdmin = user?.role === 'ADMIN';

  const invalidDays = useMemo(
    () => slots.filter((s) => s.endMin <= s.startMin).map((s) => s.weekday),
    [slots],
  );

  const load = useCallback(async (id: string) => {
    const token = getAccessToken();
    if (!token) return;
    const [weekly, abs] = await Promise.all([
      apiFetch<Slot[]>(`/artists/${id}/availability`),
      apiFetch<Absence[]>(`/artists/${id}/absences`, { accessToken: token }),
    ]);
    setSlots(
      weekly.length
        ? weekly
        : [1, 2, 3, 4, 5].map((weekday) => ({
            weekday,
            startMin: DEFAULT_START,
            endMin: DEFAULT_END,
          })),
    );
    setAbsences(abs);
  }, []);

  useEffect(() => {
    const token = getAccessToken();
    const stored = getStoredUser();
    if (!token || !stored) {
      setAccess('denied');
      router.replace('/logowanie');
      return;
    }
    if (stored.role !== 'ARTIST' && stored.role !== 'ADMIN') {
      setAccess('denied');
      router.replace('/zgloszenia');
      return;
    }

    setUser(stored);
    setAccess('allowed');

    if (stored.role === 'ADMIN') {
      apiFetch<ArtistOption[]>('/artists')
        .then((list) => {
          setArtists(list);
          const preferred =
            (queryArtistId && list.find((a) => a.userId === queryArtistId)?.userId) ||
            list[0]?.userId;
          if (!preferred) {
            setError('Brak aktywnych artystów');
            return;
          }
          setArtistId(preferred);
          return load(preferred);
        })
        .catch((err: Error) => setError(err.message));
      return;
    }

    setArtistId(stored.id);
    load(stored.id).catch((err: Error) => setError(err.message));
  }, [load, queryArtistId, router]);

  async function selectArtist(id: string) {
    setArtistId(id);
    setError(null);
    router.replace(`/grafik?artistId=${encodeURIComponent(id)}`);
    try {
      await load(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się wczytać grafiku');
    }
  }

  function updateSlot(weekday: number, field: 'startMin' | 'endMin', value: string) {
    const mins = timeToMin(value);
    setSlots((prev) => {
      const exists = prev.find((s) => s.weekday === weekday);
      if (!exists) {
        return [
          ...prev,
          {
            weekday,
            startMin: field === 'startMin' ? mins : DEFAULT_START,
            endMin: field === 'endMin' ? mins : DEFAULT_END,
          },
        ];
      }
      return prev.map((s) => (s.weekday === weekday ? { ...s, [field]: mins } : s));
    });
  }

  function toggleDay(weekday: number, enabled: boolean) {
    if (enabled) {
      setSlots((prev) =>
        prev.some((s) => s.weekday === weekday)
          ? prev
          : [...prev, { weekday, startMin: DEFAULT_START, endMin: DEFAULT_END }],
      );
    } else {
      setSlots((prev) => prev.filter((s) => s.weekday !== weekday));
    }
  }

  function applyWeekdayPreset() {
    setSlots(
      [1, 2, 3, 4, 5].map((weekday) => ({
        weekday,
        startMin: DEFAULT_START,
        endMin: DEFAULT_END,
      })),
    );
  }

  function clearWeek() {
    setSlots([]);
  }

  async function saveWeekly(e: FormEvent) {
    e.preventDefault();
    if (!artistId) return;
    if (invalidDays.length) {
      setError('Godzina zakończenia musi być późniejsza niż rozpoczęcia.');
      return;
    }
    const token = getAccessToken();
    if (!token) return;
    setSavePending(true);
    setError(null);
    setSavedFlash(false);
    try {
      const saved = await apiFetch<Slot[]>(`/artists/${artistId}/availability`, {
        method: 'PUT',
        accessToken: token,
        body: JSON.stringify({
          slots: slots.map(({ weekday, startMin, endMin }) => ({ weekday, startMin, endMin })),
        }),
      });
      setSlots(saved);
      setSavedFlash(true);
      window.setTimeout(() => setSavedFlash(false), 2500);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nie udało się zapisać grafiku');
    } finally {
      setSavePending(false);
    }
  }

  async function addAbsence(e: FormEvent) {
    e.preventDefault();
    if (!artistId) return;
    const token = getAccessToken();
    if (!token) return;
    setAbsPending(true);
    setError(null);
    try {
      await apiFetch(`/artists/${artistId}/absences`, {
        method: 'POST',
        accessToken: token,
        body: JSON.stringify({
          startsAt: new Date(absStart).toISOString(),
          endsAt: new Date(absEnd).toISOString(),
          reason: absReason || undefined,
        }),
      });
      setAbsStart('');
      setAbsEnd('');
      setAbsReason('');
      await load(artistId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nie udało się dodać nieobecności');
    } finally {
      setAbsPending(false);
    }
  }

  async function removeAbsence(id: string) {
    if (!artistId) return;
    const token = getAccessToken();
    if (!token) return;
    try {
      await apiFetch(`/artists/${artistId}/absences/${id}`, {
        method: 'DELETE',
        accessToken: token,
      });
      await load(artistId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nie udało się usunąć');
    }
  }

  if (access !== 'allowed') {
    return (
      <main className="page-wide">
        <p className="lede">{access === 'loading' ? 'Ładowanie…' : 'Brak dostępu do grafiku.'}</p>
        {access === 'denied' ? (
          <Link href="/zgloszenia" className="btn-text mt-4">
            Wróć do zgłoszeń
          </Link>
        ) : null}
      </main>
    );
  }

  const selectedName =
    artists.find((a) => a.userId === artistId)?.displayName ||
    (isAdmin ? 'Artysta' : 'Twój grafik');

  return (
    <main>
      <PageHero
        eyebrow="Terminy"
        title="Grafik"
        description={
          isAdmin
            ? `Godziny pracy i nieobecności — obecnie: ${selectedName}.`
            : 'Ustaw dni pracy i zablokuj nieobecności, żeby klienci widzieli wolne terminy.'
        }
        backHref={isAdmin ? '/admin' : '/zgloszenia'}
        backLabel={isAdmin ? '← Administracja' : '← Zgłoszenia'}
        actions={
          <Link
            href={isAdmin ? '/admin/kalendarz' : '/kalendarz'}
            className="btn-ghost-on-dark no-underline"
          >
            Kalendarz sesji
          </Link>
        }
      />

      <div className="page-wide !pt-10">
        {error ? (
          <p className="alert mb-6" role="alert">
            {error}
          </p>
        ) : null}
        {savedFlash ? (
          <p className="alert mb-6" role="status">
            Grafik zapisany.
          </p>
        ) : null}

        {isAdmin ? (
          <div className="section-card mb-8">
            <label className="field max-w-md">
              <span className="field-label">Artysta</span>
              <select
                className="field-input"
                value={artistId ?? ''}
                onChange={(e) => void selectArtist(e.target.value)}
                disabled={!artists.length}
              >
                {artists.map((a) => (
                  <option key={a.userId} value={a.userId}>
                    {a.displayName}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : null}

        <form onSubmit={saveWeekly} className="flex flex-col gap-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="section-title">Tydzień roboczy</h2>
              <p className="mt-1 text-sm text-ink-muted">
                Włącz dzień i ustaw godziny. Klienci rezerwują tylko w tych oknach.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-ghost btn-sm" onClick={applyWeekdayPreset}>
                Pn–Pt 10–18
              </button>
              <button type="button" className="btn-ghost btn-sm" onClick={clearWeek}>
                Wyczyść
              </button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
            {[1, 2, 3, 4, 5, 6, 7].map((wd) => {
              const slot = slots.find((s) => s.weekday === wd);
              const on = Boolean(slot);
              const invalid = on && slot && slot.endMin <= slot.startMin;
              return (
                <div key={wd} className={`day-card ${on ? 'day-card-on' : 'day-card-off'}`}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink">{WEEKDAY_LABELS[wd]}</p>
                      <p className="mt-0.5 text-xs text-ink-faint">
                        {on
                          ? `${minToTime(slot!.startMin)} – ${minToTime(slot!.endMin)}`
                          : 'Dzień wolny'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-ink-muted">{on ? 'Praca' : 'Wolne'}</span>
                      <UiSwitch
                        checked={on}
                        onChange={(next) => toggleDay(wd, next)}
                        label={`${WEEKDAY_LABELS[wd]}: ${on ? 'praca' : 'wolne'}`}
                      />
                    </div>
                  </div>

                  {on ? (
                    <div className="mt-4 flex flex-wrap items-end gap-3">
                      <label className="field min-w-[7.5rem] flex-1 sm:flex-none">
                        <span className="field-label">Od</span>
                        <input
                          type="time"
                          value={minToTime(slot!.startMin)}
                          onChange={(e) => updateSlot(wd, 'startMin', e.target.value)}
                          className="field-input"
                        />
                      </label>
                      <label className="field min-w-[7.5rem] flex-1 sm:flex-none">
                        <span className="field-label">Do</span>
                        <input
                          type="time"
                          value={minToTime(slot!.endMin)}
                          onChange={(e) => updateSlot(wd, 'endMin', e.target.value)}
                          className={`field-input ${invalid ? 'border-ink' : ''}`}
                        />
                      </label>
                      {invalid ? (
                        <p className="w-full text-xs text-ink-muted">
                          Koniec musi być później niż start.
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={savePending || invalidDays.length > 0} className="btn-primary">
              {savePending ? 'Zapisywanie…' : 'Zapisz grafik'}
            </button>
            <p className="text-xs text-ink-faint">
              {slots.length === 0
                ? 'Brak dni pracy — studio będzie niedostępne w rezerwacjach.'
                : `${slots.length} ${slots.length === 1 ? 'dzień' : 'dni'} pracy w tygodniu`}
            </p>
          </div>
        </form>

        <section className="mt-12">
          <h2 className="section-title">Nieobecności</h2>
          <p className="mt-1 text-sm text-ink-muted">
            Urlopy i przerwy blokują terminy w wybranym zakresie.
          </p>

          <div className="mt-5 grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
            <div className="section-card">
              {absences.length === 0 ? (
                <EmptyState
                  title="Brak nieobecności"
                  description="Dodaj zakres dat, gdy artysta nie przyjmuje klientów."
                />
              ) : (
                <ul className="flex flex-col gap-2">
                  {absences.map((a) => (
                    <li key={a.id} className="list-row flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0 text-sm">
                        <p className="font-medium text-ink">
                          {new Date(a.startsAt).toLocaleString('pl-PL')} –{' '}
                          {new Date(a.endsAt).toLocaleString('pl-PL')}
                        </p>
                        {a.reason ? <p className="mt-0.5 text-ink-muted">{a.reason}</p> : null}
                      </div>
                      <button
                        type="button"
                        className="btn-danger"
                        onClick={() => void removeAbsence(a.id)}
                      >
                        Usuń
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <form onSubmit={addAbsence} className="section-card flex flex-col gap-3">
              <h3 className="text-sm font-medium text-ink">Dodaj nieobecność</h3>
              <label className="field">
                <span className="field-label">Od</span>
                <input
                  type="datetime-local"
                  required
                  value={absStart}
                  onChange={(e) => setAbsStart(e.target.value)}
                  className="field-input"
                />
              </label>
              <label className="field">
                <span className="field-label">Do</span>
                <input
                  type="datetime-local"
                  required
                  value={absEnd}
                  onChange={(e) => setAbsEnd(e.target.value)}
                  className="field-input"
                />
              </label>
              <label className="field">
                <span className="field-label">Powód (opcjonalnie)</span>
                <input
                  value={absReason}
                  onChange={(e) => setAbsReason(e.target.value)}
                  className="field-input"
                  placeholder="np. urlop"
                />
              </label>
              <button type="submit" disabled={absPending} className="btn-primary self-start">
                {absPending ? 'Dodawanie…' : 'Dodaj nieobecność'}
              </button>
            </form>
          </div>
        </section>
      </div>
    </main>
  );
}

export default function SchedulePage() {
  return (
    <Suspense
      fallback={
        <main className="page-wide">
          <p className="lede">Ładowanie…</p>
        </main>
      }
    >
      <GrafikInner />
    </Suspense>
  );
}
