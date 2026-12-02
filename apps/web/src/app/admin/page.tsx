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
    desc: 'Konta, profile, style, stawki i aktywność',
  },
  {
    href: '/admin/kalkulator',
    title: 'Kalkulator',
    desc: 'Bazy cenowe i mnożniki wyceny orientacyjnej',
  },
  {
    href: '/admin/kalendarz',
    title: 'Kalendarz studia',
    desc: 'Sesje wszystkich artystów z filtrem',
  },
  {
    href: '/grafik',
    title: 'Grafik',
    desc: 'Godziny pracy i nieobecności artystów',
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
        title="Administracja"
        description="Zarządzanie artystami, wyceną, grafikiem i kalendarzem całego studia."
        backHref="/zgloszenia"
        backLabel="← Zgłoszenia"
      />
      <div className="page-wide !pt-10">
        <ul className="grid gap-3 sm:grid-cols-2">
          {LINKS.map((l) => (
            <li key={l.href}>
              <Link href={l.href} className="section-card block no-underline transition hover:border-ink/25">
                <p className="font-display text-2xl tracking-tight text-ink">{l.title}</p>
                <p className="mt-2 text-sm leading-relaxed text-ink-muted">{l.desc}</p>
                <p className="mt-4 text-xs font-medium uppercase tracking-[0.12em] text-ink-faint">
                  Otwórz →
                </p>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}
