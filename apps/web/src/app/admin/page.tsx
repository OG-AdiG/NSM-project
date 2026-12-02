'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { PageHero } from '@/components/page-hero';
import { getAccessToken, getStoredUser } from '@/lib/auth-storage';

const LINKS = [
  {
    href: '/admin/artysci',
    title: 'Artyści',
    desc: 'Konta, profile, style, stawki i aktywność (FR-26)',
  },
  {
    href: '/admin/kalkulator',
    title: 'Kalkulator',
    desc: 'Bazy cenowe i mnożniki wyceny orientacyjnej (FR-27)',
  },
  {
    href: '/admin/kalendarz',
    title: 'Kalendarz studia',
    desc: 'Sesje wszystkich artystów z filtrem (FR-28)',
  },
] as const;

export default function AdminHubPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const token = getAccessToken();
    const user = getStoredUser();
    if (!token || !user) {
      router.replace('/logowanie');
      return;
    }
    if (user.role !== 'ADMIN') {
      router.replace('/zgloszenia');
      return;
    }
    setReady(true);
  }, [router]);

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
        eyebrow="Studio"
        title="Panel administratora"
        description="Zarządzanie artystami, parametrami wyceny i kalendarzem całego studia."
        backHref="/zgloszenia"
        backLabel="← Zgłoszenia"
      />
      <div className="page-wide !pt-10">
        <ul className="grid gap-4 sm:grid-cols-3">
          {LINKS.map((l) => (
            <li key={l.href}>
              <Link
                href={l.href}
                className="block border border-paper-line px-5 py-6 no-underline transition hover:border-ink/30 hover:bg-paper-soft"
              >
                <p className="font-display text-xl text-ink">{l.title}</p>
                <p className="mt-2 text-sm text-ink-muted">{l.desc}</p>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}
