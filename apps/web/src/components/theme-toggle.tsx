'use client';

import { useEffect, useState } from 'react';

const STORAGE_KEY = 'nsm-theme';

export type ThemeMode = 'light' | 'dark';

export function applyTheme(theme: ThemeMode) {
  const dark = theme === 'dark';
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#121110' : '#fafafa');
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<ThemeMode>('light');

  useEffect(() => {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') {
      applyTheme(stored);
      setTheme(stored);
      return;
    }
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const sync = () => {
      if (localStorage.getItem(STORAGE_KEY)) return;
      const next: ThemeMode = media.matches ? 'dark' : 'light';
      applyTheme(next);
      setTheme(next);
    };
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);

  function toggle() {
    const current: ThemeMode = document.documentElement.classList.contains('dark')
      ? 'dark'
      : 'light';
    const next: ThemeMode = current === 'dark' ? 'light' : 'dark';
    localStorage.setItem(STORAGE_KEY, next);
    applyTheme(next);
    setTheme(next);
  }

  return (
    <button
      type="button"
      className="inline-flex h-10 w-10 items-center justify-center rounded-soft border border-paper-line bg-paper-pure text-ink transition hover:border-ink/30 hover:bg-paper-soft"
      aria-label="Przełącz jasny i ciemny motyw"
      title={theme === 'dark' ? 'Jasny motyw' : 'Ciemny motyw'}
      onClick={toggle}
    >
      <svg className="hidden dark:block" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
        <circle cx="8" cy="8" r="3.1" stroke="currentColor" strokeWidth="1.4" />
        <path
          d="M8 1.4v1.5M8 13.1v1.5M1.4 8h1.5M13.1 8h1.5M3.2 3.2l1.1 1.1M11.7 11.7l1.1 1.1M12.8 3.2l-1.1 1.1M4.3 11.7l-1.1 1.1"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
      <svg className="block dark:hidden" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
        <path
          d="M13.2 10.4A5.4 5.4 0 0 1 5.6 2.8 5.6 5.6 0 1 0 13.2 10.4Z"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}
