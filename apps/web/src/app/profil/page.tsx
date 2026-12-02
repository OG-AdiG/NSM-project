'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { PageHero } from '@/components/page-hero';
import { apiFetch } from '@/lib/api';
import {
  clearSession,
  getAccessToken,
  getRefreshToken,
  getStoredUser,
  StoredUser,
} from '@/lib/auth-storage';

const ROLE_LABELS: Record<StoredUser['role'], string> = {
  CLIENT: 'Klient',
  ARTIST: 'Artysta',
  ADMIN: 'Administrator',
};

export default function ProfilePage() {
  const router = useRouter();
  const [user, setUser] = useState<StoredUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const token = getAccessToken();
    if (!token) {
      router.replace('/logowanie');
      return;
    }
    setUser(getStoredUser());
    apiFetch<StoredUser>('/auth/me', { accessToken: token })
      .then(setUser)
      .catch(() => setError('Sesja wygasła. Zaloguj się ponownie.'))
      .finally(() => setLoading(false));
  }, [router]);

  async function logout() {
    const refreshToken = getRefreshToken();
    try {
      if (refreshToken) {
        await apiFetch('/auth/logout', {
          method: 'POST',
          body: JSON.stringify({ refreshToken }),
        });
      }
    } finally {
      clearSession();
      router.push('/');
    }
  }

  if (loading) {
    return (
      <main className="page-wide">
        <p className="lede">Ładowanie…</p>
      </main>
    );
  }

  if (error || !user) {
    return (
      <main className="page-narrow">
        <p className="alert" role="alert">
          {error ?? 'Brak sesji'}
        </p>
        <Link href="/logowanie" className="btn-primary mt-4 inline-flex no-underline">
          Zaloguj się
        </Link>
      </main>
    );
  }

  const displayName =
    [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email.split('@')[0];
  const verified = Boolean(user.emailVerifiedAt);

  return (
    <main>
      <PageHero
        eyebrow="Konto"
        title="Profil"
        description="Dane konta, rola w studio i skróty do ustawień."
        backHref="/zgloszenia"
        backLabel="← Zgłoszenia"
        actions={
          <Link href="/ustawienia" className="btn-ghost-on-dark no-underline">
            Ustawienia
          </Link>
        }
      />

      <div className="page-narrow !pt-10">
        <section className="overflow-hidden rounded-soft border border-paper-line bg-paper-pure">
          <div className="border-b border-paper-line px-5 py-6 sm:px-6">
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink-faint">
              Zalogowany jako
            </p>
            <h2 className="mt-2 font-display text-3xl tracking-tight text-ink sm:text-4xl">
              {displayName}
            </h2>
            <div className="mt-4 flex flex-wrap gap-2">
              <span className="status-pill status-pill-strong">{ROLE_LABELS[user.role]}</span>
              <span className={`status-pill ${verified ? '' : '!border-ink/20 !text-ink'}`}>
                {verified ? 'E-mail potwierdzony' : 'E-mail niepotwierdzony'}
              </span>
            </div>
          </div>

          <dl className="divide-y divide-paper-line">
            <div className="grid gap-1 px-5 py-4 sm:grid-cols-[10rem_1fr] sm:items-baseline sm:gap-6 sm:px-6">
              <dt className="text-xs uppercase tracking-[0.08em] text-ink-faint">Imię i nazwisko</dt>
              <dd className="text-sm text-ink">
                {[user.firstName, user.lastName].filter(Boolean).join(' ') || 'Nie podano'}
              </dd>
            </div>
            <div className="grid gap-1 px-5 py-4 sm:grid-cols-[10rem_1fr] sm:items-baseline sm:gap-6 sm:px-6">
              <dt className="text-xs uppercase tracking-[0.08em] text-ink-faint">E-mail</dt>
              <dd className="break-all text-sm text-ink">{user.email}</dd>
            </div>
            <div className="grid gap-1 px-5 py-4 sm:grid-cols-[10rem_1fr] sm:items-baseline sm:gap-6 sm:px-6">
              <dt className="text-xs uppercase tracking-[0.08em] text-ink-faint">Rola</dt>
              <dd className="text-sm text-ink">{ROLE_LABELS[user.role]}</dd>
            </div>
            <div className="grid gap-1 px-5 py-4 sm:grid-cols-[10rem_1fr] sm:items-baseline sm:gap-6 sm:px-6">
              <dt className="text-xs uppercase tracking-[0.08em] text-ink-faint">Weryfikacja</dt>
              <dd className="text-sm text-ink">
                {verified
                  ? `Potwierdzono ${new Date(user.emailVerifiedAt!).toLocaleDateString('pl-PL')}`
                  : 'Adres e-mail nie został jeszcze potwierdzony'}
              </dd>
            </div>
          </dl>
        </section>

        <section className="mt-6 overflow-hidden rounded-soft border border-paper-line bg-paper-pure">
          <p className="border-b border-paper-line px-5 py-3 text-xs font-medium uppercase tracking-[0.12em] text-ink-faint sm:px-6">
            Skróty
          </p>
          <ul className="divide-y divide-paper-line">
            <li>
              <Link
                href="/ustawienia"
                className="flex items-center justify-between gap-3 px-5 py-4 text-sm text-ink no-underline transition hover:bg-paper-soft/70 sm:px-6"
              >
                <span>
                  <span className="block font-medium">Ustawienia</span>
                  <span className="mt-0.5 block text-xs text-ink-muted">
                    Hasło, powiadomienia, preferencje
                  </span>
                </span>
                <span className="text-ink-faint" aria-hidden>
                  →
                </span>
              </Link>
            </li>
            <li>
              <Link
                href="/zgloszenia"
                className="flex items-center justify-between gap-3 px-5 py-4 text-sm text-ink no-underline transition hover:bg-paper-soft/70 sm:px-6"
              >
                <span>
                  <span className="block font-medium">Zgłoszenia</span>
                  <span className="mt-0.5 block text-xs text-ink-muted">
                    Twoje projekty i wyceny
                  </span>
                </span>
                <span className="text-ink-faint" aria-hidden>
                  →
                </span>
              </Link>
            </li>
            <li>
              <Link
                href="/rezerwacje"
                className="flex items-center justify-between gap-3 px-5 py-4 text-sm text-ink no-underline transition hover:bg-paper-soft/70 sm:px-6"
              >
                <span>
                  <span className="block font-medium">Rezerwacje</span>
                  <span className="mt-0.5 block text-xs text-ink-muted">
                    Terminy, zadatek i dokumenty
                  </span>
                </span>
                <span className="text-ink-faint" aria-hidden>
                  →
                </span>
              </Link>
            </li>
            {user.role === 'ARTIST' ? (
              <li>
                <Link
                  href="/kalendarz"
                  className="flex items-center justify-between gap-3 px-5 py-4 text-sm text-ink no-underline transition hover:bg-paper-soft/70 sm:px-6"
                >
                  <span>
                    <span className="block font-medium">Kalendarz</span>
                    <span className="mt-0.5 block text-xs text-ink-muted">
                      Tygodniowy podgląd Twoich sesji
                    </span>
                  </span>
                  <span className="text-ink-faint" aria-hidden>
                    →
                  </span>
                </Link>
              </li>
            ) : null}
            {user.role === 'ADMIN' ? (
              <li>
                <Link
                  href="/admin"
                  className="flex items-center justify-between gap-3 px-5 py-4 text-sm text-ink no-underline transition hover:bg-paper-soft/70 sm:px-6"
                >
                  <span>
                    <span className="block font-medium">Administracja</span>
                    <span className="mt-0.5 block text-xs text-ink-muted">
                      Artyści, kalkulator, kalendarz
                    </span>
                  </span>
                  <span className="text-ink-faint" aria-hidden>
                    →
                  </span>
                </Link>
              </li>
            ) : null}
          </ul>
        </section>

        <div className="mt-8 flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => void logout()} className="btn-danger">
            Wyloguj się
          </button>
        </div>
      </div>
    </main>
  );
}
