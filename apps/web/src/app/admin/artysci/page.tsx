'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { STYLE_OPTIONS } from '@nsm/shared';
import { PageHero } from '@/components/page-hero';
import { apiFetch, ApiError } from '@/lib/api';
import { getAccessToken, getStoredUser } from '@/lib/auth-storage';

type ArtistRow = {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  artistProfile: {
    displayName: string;
    styles: string[];
    bio: string | null;
    hourlyRatePln: number | null;
    active: boolean;
  } | null;
};

export default function AdminArtistsPage() {
  const router = useRouter();
  const [items, setItems] = useState<ArtistRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [styles, setStyles] = useState('');
  const [bio, setBio] = useState('');
  const [hourlyRatePln, setHourlyRatePln] = useState('');

  const load = useCallback(async () => {
    const token = getAccessToken();
    if (!token) return;
    const data = await apiFetch<ArtistRow[]>('/admin/artists', { accessToken: token });
    setItems(data);
  }, []);

  useEffect(() => {
    const token = getAccessToken();
    const user = getStoredUser();
    if (!token || user?.role !== 'ADMIN') {
      router.replace(token ? '/zgloszenia' : '/logowanie');
      return;
    }
    setReady(true);
    load().catch((err: Error) => setError(err.message));
  }, [load, router]);

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    const token = getAccessToken();
    if (!token) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await apiFetch<{ message: string; temporaryPassword?: string }>(
        '/admin/artists',
        {
          method: 'POST',
          accessToken: token,
          body: JSON.stringify({
            email,
            password: password || undefined,
            firstName,
            lastName,
            displayName: displayName || `${firstName} ${lastName}`.trim(),
            styles: styles
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
            bio: bio || undefined,
            hourlyRatePln: hourlyRatePln ? Number(hourlyRatePln) : undefined,
          }),
        },
      );
      setInfo(
        res.temporaryPassword
          ? `${res.message} Hasło: ${res.temporaryPassword}`
          : res.message,
      );
      setEmail('');
      setPassword('');
      setFirstName('');
      setLastName('');
      setDisplayName('');
      setStyles('');
      setBio('');
      setHourlyRatePln('');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nie udało się utworzyć');
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(userId: string, active: boolean) {
    const token = getAccessToken();
    if (!token) return;
    setError(null);
    try {
      await apiFetch(`/admin/artists/${userId}`, {
        method: 'PATCH',
        accessToken: token,
        body: JSON.stringify({ active: !active }),
      });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nie udało się zapisać');
    }
  }

  async function saveRate(userId: string, value: string) {
    const token = getAccessToken();
    if (!token) return;
    const n = value.trim() === '' ? null : Number(value);
    if (n != null && (!Number.isFinite(n) || n < 0)) {
      setError('Nieprawidłowa stawka');
      return;
    }
    try {
      await apiFetch(`/admin/artists/${userId}`, {
        method: 'PATCH',
        accessToken: token,
        body: JSON.stringify({ hourlyRatePln: n }),
      });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nie udało się zapisać stawki');
    }
  }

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
        title="Artyści"
        description="Twórz konta, ustawiaj style i stawki, włączaj lub wyłączaj widoczność w formularzu."
        backHref="/admin"
        backLabel="← Administracja"
      />
      <div className="page-wide !pt-10">
        {error ? (
          <p className="alert mb-4" role="alert">
            {error}
          </p>
        ) : null}
        {info ? (
          <p className="alert mb-4" role="status">
            {info}
          </p>
        ) : null}

        <section className="section-card max-w-3xl">
          <h2 className="section-title">Nowy artysta</h2>
          <form onSubmit={(e) => void onCreate(e)} className="mt-5 grid gap-3 sm:grid-cols-2">
            <label className="field sm:col-span-2">
              <span className="field-label">E-mail</span>
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="field-input"
              />
            </label>
            <label className="field">
              <span className="field-label">Imię</span>
              <input
                required
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className="field-input"
              />
            </label>
            <label className="field">
              <span className="field-label">Nazwisko</span>
              <input
                required
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                className="field-input"
              />
            </label>
            <label className="field sm:col-span-2">
              <span className="field-label">Nazwa wyświetlana</span>
              <input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Domyślnie: imię + nazwisko"
                className="field-input"
              />
            </label>
            <label className="field sm:col-span-2">
              <span className="field-label">Style (po przecinku)</span>
              <input
                value={styles}
                onChange={(e) => setStyles(e.target.value)}
                placeholder={STYLE_OPTIONS.slice(0, 4).join(', ')}
                className="field-input"
              />
            </label>
            <label className="field">
              <span className="field-label">Stawka godz. (zł)</span>
              <input
                type="number"
                min={0}
                value={hourlyRatePln}
                onChange={(e) => setHourlyRatePln(e.target.value)}
                className="field-input"
              />
            </label>
            <label className="field">
              <span className="field-label">Hasło (opcjonalne)</span>
              <input
                type="text"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Wygenerujemy i wyślemy e-mail"
                className="field-input"
              />
            </label>
            <label className="field sm:col-span-2">
              <span className="field-label">Bio</span>
              <textarea
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                rows={2}
                className="field-input"
              />
            </label>
            <button type="submit" disabled={busy} className="btn-primary sm:col-span-2 self-start">
              {busy ? 'Tworzę…' : 'Utwórz artystę'}
            </button>
          </form>
        </section>

        <section className="mt-12">
          <h2 className="section-title">Lista ({items.length})</h2>
          <ul className="mt-4 flex flex-col gap-3">
            {items.map((a) => (
              <li key={a.id} className="list-row">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="font-display text-xl tracking-tight text-ink">
                      {a.artistProfile?.displayName ||
                        [a.firstName, a.lastName].filter(Boolean).join(' ') ||
                        a.email}
                    </p>
                    <p className="mt-1 text-xs text-ink-faint">{a.email}</p>
                    <p className="mt-1 text-sm text-ink-muted">
                      {(a.artistProfile?.styles ?? []).join(', ') || 'Brak stylów'}
                      {a.artistProfile?.hourlyRatePln != null
                        ? ` · ${a.artistProfile.hourlyRatePln} zł/h`
                        : ''}
                    </p>
                    <span
                      className={`status-pill mt-3 inline-flex ${
                        a.artistProfile?.active ? 'status-pill-strong' : ''
                      }`}
                    >
                      {a.artistProfile?.active ? 'Aktywny' : 'Nieaktywny'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="field">
                      <span className="field-label">Stawka zł/h</span>
                      <input
                        type="number"
                        min={0}
                        defaultValue={a.artistProfile?.hourlyRatePln ?? ''}
                        className="field-input w-28"
                        onBlur={(e) => void saveRate(a.id, e.target.value)}
                      />
                    </label>
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      onClick={() =>
                        void toggleActive(a.id, Boolean(a.artistProfile?.active))
                      }
                    >
                      {a.artistProfile?.active ? 'Dezaktywuj' : 'Aktywuj'}
                    </button>
                    <Link
                      href={`/grafik?artistId=${encodeURIComponent(a.id)}`}
                      className="btn-primary btn-sm no-underline"
                    >
                      Grafik
                    </Link>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}
