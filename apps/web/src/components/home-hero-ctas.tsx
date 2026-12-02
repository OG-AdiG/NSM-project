'use client';

import Link from 'next/link';
import { useAuth } from '@/components/auth-provider';

export function HomeHeroCtas() {
  const { ready, isAuthenticated } = useAuth();

  if (!ready) {
    return (
      <div className="hero-enter mt-9 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:gap-3" aria-hidden>
        <span className="h-11 w-full rounded-soft bg-white/15 sm:h-10 sm:w-36" />
        <span className="h-11 w-full rounded-soft bg-white/8 sm:h-10 sm:w-28" />
      </div>
    );
  }

  if (isAuthenticated) {
    return (
      <div className="hero-enter hero-actions mt-9 flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:flex-wrap sm:gap-3">
        <Link href="/zgloszenie" className="btn-on-dark no-underline">
          Nowe zgłoszenie
        </Link>
        <Link href="/zgloszenia" className="btn-ghost-on-dark no-underline">
          Mój panel
        </Link>
      </div>
    );
  }

  return (
    <div className="hero-enter hero-actions mt-9 flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:flex-wrap sm:gap-3">
      <Link href="/zgloszenie" className="btn-on-dark no-underline">
        Nowe zgłoszenie
      </Link>
      <Link href="/logowanie" className="btn-ghost-on-dark no-underline">
        Zaloguj się
      </Link>
    </div>
  );
}
