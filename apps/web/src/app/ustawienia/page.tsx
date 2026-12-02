'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { PageHero } from '@/components/page-hero';
import { getAccessToken, getStoredUser, StoredUser } from '@/lib/auth-storage';

type RowProps = {
  title: string;
  description: string;
  href?: string;
  actionLabel?: string;
  meta?: string;
};

function SettingsRow({ title, description, href, actionLabel, meta }: RowProps) {
  const inner = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-ink">{title}</span>
        <span className="mt-1 block text-sm leading-relaxed text-ink-muted">{description}</span>
        {meta ? <span className="mt-2 block text-xs text-ink-faint">{meta}</span> : null}
      </span>
      {actionLabel ? (
        <span className="shrink-0 text-xs font-medium uppercase tracking-[0.12em] text-ink-faint">
          {actionLabel}
        </span>
      ) : null}
    </>
  );

  if (href) {
    return (
      <li>
        <Link
          href={href}
          className="flex items-start justify-between gap-4 px-5 py-5 text-ink no-underline transition hover:bg-paper-soft/70 sm:px-6"
        >
          {inner}
        </Link>
      </li>
    );
  }

  return <li className="flex items-start justify-between gap-4 px-5 py-5 sm:px-6">{inner}</li>;
}

export default function SettingsPage() {
  const router = useRouter();
  const [user, setUser] = useState<StoredUser | null>(null);

  useEffect(() => {
    if (!getAccessToken()) {
      router.replace('/logowanie');
      return;
    }
    setUser(getStoredUser());
  }, [router]);

  return (
    <main>
      <PageHero
        eyebrow="Konto"
        title="Ustawienia"
        description="Hasło, powiadomienia i dane konta — bez zbędnego hałasu."
        backHref="/profil"
        backLabel="← Profil"
      />

      <div className="page-narrow !pt-10">
        <section className="overflow-hidden rounded-soft border border-paper-line bg-paper-pure">
          <header className="border-b border-paper-line px-5 py-4 sm:px-6">
            <h2 className="font-display text-2xl tracking-tight text-ink">Konto</h2>
            <p className="mt-1 text-sm text-ink-muted">
              Podstawowe dane i dostęp do profilu.
            </p>
          </header>
          <ul className="divide-y divide-paper-line">
            <SettingsRow
              title="Profil"
              description="Imię, e-mail, rola i status weryfikacji."
              href="/profil"
              actionLabel="Otwórz →"
              meta={user?.email ?? undefined}
            />
            <SettingsRow
              title="Hasło"
              description="Zresetuj hasło przez link wysłany na adres e-mail powiązany z kontem."
              href="/przypomnij-haslo"
              actionLabel="Reset →"
            />
          </ul>
        </section>

        <section className="mt-6 overflow-hidden rounded-soft border border-paper-line bg-paper-pure">
          <header className="border-b border-paper-line px-5 py-4 sm:px-6">
            <h2 className="font-display text-2xl tracking-tight text-ink">Powiadomienia</h2>
            <p className="mt-1 text-sm text-ink-muted">
              Co studio wysyła automatycznie na Twoją skrzynkę.
            </p>
          </header>
          <ul className="divide-y divide-paper-line">
            <SettingsRow
              title="E-mail transakcyjny"
              description="Potwierdzenia wycen, wiadomości w wątku zgłoszenia oraz przypomnienia o terminach i zadatku."
              meta={
                user?.email
                  ? `Wysyłane na ${user.email}`
                  : 'Wysyłane na adres powiązany z kontem'
              }
            />
            <SettingsRow
              title="Przypomnienia o sesji"
              description="Przed wizytą dostaniesz przypomnienie z terminem i statusem dokumentów."
            />
          </ul>
        </section>

        <section className="mt-6 overflow-hidden rounded-soft border border-paper-line bg-paper-pure">
          <header className="border-b border-paper-line px-5 py-4 sm:px-6">
            <h2 className="font-display text-2xl tracking-tight text-ink">Bezpieczeństwo</h2>
            <p className="mt-1 text-sm text-ink-muted">Sesja i wylogowanie na tym urządzeniu.</p>
          </header>
          <ul className="divide-y divide-paper-line">
            <SettingsRow
              title="Aktywna sesja"
              description="Jesteś zalogowany w tej przeglądarce. Wylogowanie kończy dostęp od razu."
              href="/profil"
              actionLabel="Profil →"
            />
          </ul>
        </section>
      </div>
    </main>
  );
}
