'use client';

import Link from 'next/link';
import { useMemo, type ReactNode } from 'react';
import {
  SESSION_STATUS_LABELS,
  SESSION_TYPE_LABELS,
  SessionStatus,
  SessionType,
} from '@nsm/shared';
import { EmptyState } from '@/components/empty-state';

export type CalSession = {
  id: string;
  artistId: string;
  startsAt: string;
  endsAt: string;
  status: SessionStatus;
  type: SessionType;
  sessionIndex: number;
  artist?: {
    artistProfile?: { displayName: string } | null;
    firstName: string | null;
    lastName: string | null;
  };
  client?: { firstName: string | null; lastName: string | null; email: string };
  submission?: { id: string; style: string; bodyPart: string } | null;
};

export function startOfWeek(d: Date) {
  const x = new Date(d);
  const day = (x.getDay() + 6) % 7;
  x.setDate(x.getDate() - day);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function addDays(d: Date, n: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

function sameDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString('pl-PL', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function personName(
  first: string | null | undefined,
  last: string | null | undefined,
  fallback?: string | null,
) {
  const full = [first, last].filter(Boolean).join(' ');
  return full || fallback || '—';
}

const STATUS_SHORT: Record<SessionStatus, string> = {
  AWAITING_DEPOSIT: 'Zadatek',
  CONFIRMED: 'Potw.',
  COMPLETED: 'Koniec',
  CANCELLED: 'Anul.',
  NO_SHOW: 'Nieob.',
};

function SessionRow({
  s,
  showArtist,
  compact,
}: {
  s: CalSession;
  showArtist: boolean;
  compact?: boolean;
}) {
  const artistName =
    s.artist?.artistProfile?.displayName ||
    personName(s.artist?.firstName, s.artist?.lastName);
  const clientName = personName(s.client?.firstName, s.client?.lastName, s.client?.email);
  const strong = s.status === 'CONFIRMED' || s.status === 'COMPLETED';
  const waiting = s.status === 'AWAITING_DEPOSIT';
  const statusLabel = compact ? STATUS_SHORT[s.status] : SESSION_STATUS_LABELS[s.status];

  return (
    <li className="min-w-0">
      <Link
        href={s.submission ? `/zgloszenia/${s.submission.id}` : '/rezerwacje'}
        className={`group block min-w-0 overflow-hidden rounded-soft border border-transparent no-underline transition hover:border-paper-line hover:bg-paper-pure ${
          compact ? 'px-1.5 py-2' : 'px-2.5 py-2.5'
        }`}
        title={`${formatTime(s.startsAt)}–${formatTime(s.endsAt)} · ${clientName} · ${SESSION_STATUS_LABELS[s.status]}`}
      >
        <div className="flex min-w-0 items-center justify-between gap-1.5">
          <p
            className={`min-w-0 truncate font-medium tabular-nums text-ink ${
              compact ? 'text-xs' : 'text-sm'
            }`}
          >
            {formatTime(s.startsAt)}
            {!compact ? (
              <span className="font-normal text-ink-faint"> – {formatTime(s.endsAt)}</span>
            ) : null}
          </p>
          <span
            className={`inline-flex max-w-[45%] shrink-0 truncate rounded-soft border px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.06em] ${
              strong
                ? 'border-ink/20 bg-ink text-white'
                : waiting
                  ? 'border-ink/20 bg-paper-soft text-ink'
                  : 'border-paper-line bg-paper-soft text-ink-muted'
            }`}
          >
            {statusLabel}
          </span>
        </div>
        <p className={`mt-1 truncate text-ink ${compact ? 'text-xs' : 'text-sm'}`}>{clientName}</p>
        <p className="mt-0.5 truncate text-[11px] text-ink-muted">
          {SESSION_TYPE_LABELS[s.type]}
          {showArtist ? ` · ${artistName}` : ''}
          {!compact && s.submission ? ` · ${s.submission.style}` : ''}
        </p>
      </Link>
    </li>
  );
}

type Props = {
  weekStart: Date;
  onWeekStartChange: (d: Date) => void;
  sessions: CalSession[];
  loading?: boolean;
  error?: string | null;
  showArtist?: boolean;
  emptyAction?: () => void;
  toolbar?: ReactNode;
};

export function StudioWeekCalendar({
  weekStart,
  onWeekStartChange,
  sessions,
  loading,
  error,
  showArtist = false,
  emptyAction,
  toolbar,
}: Props) {
  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);

  const days = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
    [weekStart],
  );

  const weekLabel = useMemo(() => {
    const end = addDays(weekStart, 6);
    const sameMonth =
      weekStart.getMonth() === end.getMonth() && weekStart.getFullYear() === end.getFullYear();
    const startStr = weekStart.toLocaleDateString('pl-PL', {
      day: 'numeric',
      ...(sameMonth ? {} : { month: 'short' as const }),
    });
    const endStr = end.toLocaleDateString('pl-PL', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    return `${startStr} – ${endStr}`;
  }, [weekStart]);

  const sessionsByDay = useMemo(() => {
    return days.map((day) => {
      const dayStart = new Date(day);
      dayStart.setHours(0, 0, 0, 0);
      const dayEnd = addDays(dayStart, 1);
      const items = sessions
        .filter((s) => {
          const t = new Date(s.startsAt).getTime();
          return t >= dayStart.getTime() && t < dayEnd.getTime();
        })
        .sort((a, b) => +new Date(a.startsAt) - +new Date(b.startsAt));
      return { day, items, isToday: sameDay(day, today) };
    });
  }, [days, sessions, today]);

  const isCurrentWeek = weekStart.getTime() === startOfWeek(today).getTime();
  // EmptyState tylko po przejściu na inny tydzień — bieżący i tak pokazuje siatkę
  const showEmptyBanner = !loading && sessions.length === 0 && !isCurrentWeek;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink-faint">
            Tydzień
          </p>
          <h2 className="mt-1 font-display text-3xl tracking-tight text-ink sm:text-4xl">
            {weekLabel}
          </h2>
          <p className="mt-2 text-sm text-ink-muted">
            {loading
              ? 'Ładowanie sesji…'
              : sessions.length === 0
                ? 'Brak sesji w tym tygodniu'
                : `${sessions.length} ${
                    sessions.length === 1
                      ? 'sesja'
                      : sessions.length < 5
                        ? 'sesje'
                        : 'sesji'
                  } · bez anulowanych`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-ghost btn-sm"
            onClick={() => onWeekStartChange(addDays(weekStart, -7))}
          >
            ← Poprzedni
          </button>
          <button
            type="button"
            className="btn-primary btn-sm"
            onClick={() => onWeekStartChange(startOfWeek(new Date()))}
          >
            Dziś
          </button>
          <button
            type="button"
            className="btn-ghost btn-sm"
            onClick={() => onWeekStartChange(addDays(weekStart, 7))}
          >
            Następny →
          </button>
        </div>
      </div>

      {toolbar}

      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : null}

      {showEmptyBanner ? (
        <EmptyState
          title="Pusty tydzień"
          description="W wybranym zakresie nie ma aktywnych sesji. Sprawdź inny tydzień."
          action={
            emptyAction ? (
              <button type="button" className="btn-ghost btn-sm" onClick={emptyAction}>
                Wróć do bieżącego tygodnia
              </button>
            ) : null
          }
        />
      ) : null}

      <div className="space-y-4 lg:hidden">
        {sessionsByDay.map(({ day, items, isToday }) => (
          <section
            key={day.toISOString()}
            className={`overflow-hidden rounded-soft border ${
              isToday ? 'border-ink bg-paper-pure' : 'border-paper-line bg-paper-pure/80'
            }`}
          >
            <header
              className={`flex items-center justify-between gap-3 border-b px-4 py-3 ${
                isToday ? 'border-ink/15 bg-ink text-white' : 'border-paper-line'
              }`}
            >
              <div>
                <p
                  className={`text-[11px] font-medium uppercase tracking-[0.12em] ${
                    isToday ? 'text-white/65' : 'text-ink-faint'
                  }`}
                >
                  {day.toLocaleDateString('pl-PL', { weekday: 'long' })}
                  {isToday ? ' · dziś' : ''}
                </p>
                <p
                  className={`mt-0.5 font-display text-xl tracking-tight ${
                    isToday ? 'text-white' : 'text-ink'
                  }`}
                >
                  {day.toLocaleDateString('pl-PL', {
                    day: 'numeric',
                    month: 'long',
                  })}
                </p>
              </div>
              <span
                className={`text-xs tabular-nums ${isToday ? 'text-white/70' : 'text-ink-faint'}`}
              >
                {items.length}
              </span>
            </header>
            {items.length === 0 ? (
              <p className="px-4 py-5 text-sm text-ink-faint">Brak sesji</p>
            ) : (
              <ul className="divide-y divide-paper-line p-1.5">
                {items.map((s) => (
                  <SessionRow key={s.id} s={s} showArtist={showArtist} />
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>

      <div className="hidden overflow-hidden rounded-soft border border-paper-line bg-paper-pure lg:block">
        <div className="grid grid-cols-7 border-b border-paper-line">
          {sessionsByDay.map(({ day, items, isToday }) => (
            <div
              key={`h-${day.toISOString()}`}
              className={`min-w-0 overflow-hidden border-r border-paper-line px-2 py-3 last:border-r-0 sm:px-3 ${
                isToday ? 'bg-ink text-white' : 'bg-paper-soft/60'
              }`}
            >
              <p
                className={`text-[10px] font-medium uppercase tracking-[0.14em] ${
                  isToday ? 'text-white/65' : 'text-ink-faint'
                }`}
              >
                {day.toLocaleDateString('pl-PL', { weekday: 'short' })}
                {isToday ? ' · dziś' : ''}
              </p>
              <p
                className={`mt-1 font-display text-2xl tracking-tight ${
                  isToday ? 'text-white' : 'text-ink'
                }`}
              >
                {day.getDate()}
              </p>
              <p
                className={`mt-1 text-[11px] tabular-nums ${
                  isToday ? 'text-white/60' : 'text-ink-faint'
                }`}
              >
                {items.length === 0
                  ? 'wolne'
                  : `${items.length} ${items.length === 1 ? 'sesja' : 'sesje'}`}
              </p>
            </div>
          ))}
        </div>
        <div className="grid min-h-[28rem] grid-cols-7">
          {sessionsByDay.map(({ day, items, isToday }) => (
            <div
              key={`b-${day.toISOString()}`}
              className={`min-w-0 overflow-hidden border-r border-paper-line last:border-r-0 ${
                isToday ? 'bg-paper-soft/35' : ''
              }`}
            >
              {items.length === 0 ? (
                <p className="px-3 py-4 text-center text-xs text-ink-faint">—</p>
              ) : (
                <ul className="space-y-0.5 p-1">
                  {items.map((s) => (
                    <SessionRow key={s.id} s={s} showArtist={showArtist} compact />
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
