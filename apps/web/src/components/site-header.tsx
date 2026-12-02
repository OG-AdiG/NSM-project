'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useState } from 'react';
import { AccountMenu } from '@/components/account-menu';
import { useAuth } from '@/components/auth-provider';
import { NavDot, useNotifications } from '@/components/notifications-provider';
import { ThemeToggle } from '@/components/theme-toggle';

type NavItem = { href: string; label: string; badgeKey?: 'submissions' | 'reservations' };

export function SiteHeader() {
  const { ready, isAuthenticated, user } = useAuth();
  const { badge } = useNotifications();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const panelId = useId();

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setMenuOpen(false);
    }
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const mainLinks: NavItem[] = isAuthenticated
    ? [
        { href: '/zgloszenia', label: 'Zgłoszenia', badgeKey: 'submissions' },
        { href: '/rezerwacje', label: 'Rezerwacje', badgeKey: 'reservations' },
        ...((user?.role === 'ARTIST'
          ? [
              { href: '/kalendarz', label: 'Kalendarz' },
              { href: '/grafik', label: 'Grafik' },
            ]
          : user?.role === 'ADMIN'
            ? [{ href: '/grafik', label: 'Grafik' }]
            : []) as NavItem[]),
        ...((user?.role === 'ADMIN'
          ? [{ href: '/admin', label: 'Admin' }]
          : []) as NavItem[]),
      ]
    : [];

  function showBadge(key?: NavItem['badgeKey']) {
    if (!key || !badge) return false;
    return key === 'submissions' ? badge.submissions.count > 0 : badge.reservations.count > 0;
  }

  function badgeLabel(key?: NavItem['badgeKey']) {
    if (!key || !badge) return '';
    if (key === 'submissions') {
      return badge.submissions.count === 1
        ? '1 nieprzeczytana rozmowa'
        : `${badge.submissions.count} nieprzeczytane rozmowy`;
    }
    return badge.reservations.count === 1
      ? '1 powiadomienie o rezerwacji'
      : `${badge.reservations.count} powiadomienia o rezerwacjach`;
  }

  return (
    <header className="sticky top-0 z-40 border-b border-paper-line/80 bg-paper/85 pt-[env(safe-area-inset-top)] backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:gap-4 sm:px-8">
        <Link
          href="/"
          className="inline-flex min-w-0 items-center gap-2 font-display text-[1.2rem] tracking-tight text-ink no-underline sm:text-[1.35rem]"
          onClick={() => setMenuOpen(false)}
        >
          <Image
            src="/brand/nsm-ink-logo.png"
            alt=""
            width={28}
            height={28}
            className="h-7 w-7 shrink-0 rounded-full border border-paper-line bg-paper-pure object-cover"
            priority
          />
          <span className="truncate">
            NSM{' '}
            <span className="font-sans text-[0.7em] font-medium tracking-[0.12em] text-ink-muted">
              INK
            </span>
          </span>
        </Link>

        <div className="flex items-center gap-2">
        <nav className="hidden min-h-8 items-center gap-5 md:flex" aria-busy={!ready}>
          {!ready ? (
            <div className="flex items-center gap-3" aria-hidden>
              <span className="h-3 w-16 rounded-sm bg-paper-line/80" />
              <span className="h-3 w-14 rounded-sm bg-paper-line/80" />
              <span className="h-8 w-20 rounded-soft bg-paper-line/80" />
            </div>
          ) : isAuthenticated ? (
            <>
              {mainLinks.map((l) => (
                <Link
                  key={l.href}
                  href={l.href}
                  className={`nav-link ${pathname.startsWith(l.href) ? 'nav-link-active' : ''}`}
                >
                  {l.label}
                  <NavDot show={showBadge(l.badgeKey)} label={badgeLabel(l.badgeKey)} />
                </Link>
              ))}
              <AccountMenu user={user} />
            </>
          ) : (
            <>
              <Link href="/logowanie" className="nav-link">
                Zaloguj się
              </Link>
              <Link href="/rejestracja" className="btn-primary btn-sm">
                Rejestracja
              </Link>
            </>
          )}
        </nav>

        <ThemeToggle />

        <div className="flex items-center gap-2 md:hidden">
          {ready && isAuthenticated ? <AccountMenu user={user} /> : null}
          {ready && !isAuthenticated ? (
            <Link href="/rejestracja" className="btn-primary btn-sm">
              Rejestracja
            </Link>
          ) : null}
          <button
            type="button"
            className="relative inline-flex h-10 w-10 items-center justify-center rounded-soft border border-paper-line bg-paper-pure text-ink"
            aria-expanded={menuOpen}
            aria-controls={panelId}
            aria-label={menuOpen ? 'Zamknij menu' : 'Otwórz menu'}
            onClick={() => setMenuOpen((v) => !v)}
          >
            {(showBadge('submissions') || showBadge('reservations')) && !menuOpen ? (
              <span className="nav-dot !right-1.5 !top-1.5" aria-hidden />
            ) : null}
            <span className="sr-only">{menuOpen ? 'Zamknij' : 'Menu'}</span>
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
              {menuOpen ? (
                <path
                  d="M4 4l10 10M14 4 4 14"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              ) : (
                <path
                  d="M3 5h12M3 9h12M3 13h12"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              )}
            </svg>
          </button>
        </div>
        </div>
      </div>

      {menuOpen ? (
        <div
          id={panelId}
          className="border-t border-paper-line bg-paper-pure md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu nawigacji"
        >
          <nav className="mx-auto flex max-w-5xl flex-col px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {!ready ? (
              <p className="px-1 py-3 text-sm text-ink-faint">Ładowanie…</p>
            ) : (
              <>
                {mainLinks.map((l) => (
                  <Link
                    key={l.href}
                    href={l.href}
                    className={`relative rounded-soft px-3 py-3 text-base no-underline transition ${
                      pathname.startsWith(l.href)
                        ? 'bg-paper-soft font-medium text-ink'
                        : 'text-ink-muted hover:bg-paper-soft hover:text-ink'
                    }`}
                    onClick={() => setMenuOpen(false)}
                  >
                    {l.label}
                    <NavDot show={showBadge(l.badgeKey)} label={badgeLabel(l.badgeKey)} />
                  </Link>
                ))}
                {!isAuthenticated ? (
                  <Link
                    href="/logowanie"
                    className="rounded-soft px-3 py-3 text-base text-ink-muted no-underline hover:bg-paper-soft hover:text-ink"
                    onClick={() => setMenuOpen(false)}
                  >
                    Zaloguj się
                  </Link>
                ) : null}
              </>
            )}
          </nav>
        </div>
      ) : null}
    </header>
  );
}
