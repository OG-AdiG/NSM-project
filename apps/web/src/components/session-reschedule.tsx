'use client';

import { DEFAULT_SLOT_MINUTES } from '@nsm/shared';
import { useEffect, useMemo, useState } from 'react';
import { ApiError, apiFetch } from '@/lib/api';
import { getAccessToken } from '@/lib/auth-storage';

type Slot = { startsAt: string; endsAt: string };

type Props = {
  sessionId: string;
  artistId: string;
  currentStartsAt: string;
  currentEndsAt: string;
  onDone: () => Promise<void> | void;
  onCancelEdit: () => void;
};

function todayLocalIsoDate() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function dayRangeIso(dateStr: string) {
  const start = new Date(`${dateStr}T00:00:00`);
  const end = new Date(`${dateStr}T23:59:59.999`);
  return { from: start.toISOString(), to: end.toISOString() };
}

const DURATION_OPTIONS = [60, 90, 120, 180, 240] as const;

export function SessionReschedulePanel({
  sessionId,
  artistId,
  currentStartsAt,
  currentEndsAt,
  onDone,
  onCancelEdit,
}: Props) {
  const durationFromCurrent = Math.max(
    30,
    Math.round((new Date(currentEndsAt).getTime() - new Date(currentStartsAt).getTime()) / 60000),
  );

  const [date, setDate] = useState(() => {
    const d = new Date(currentStartsAt);
    if (Number.isNaN(d.getTime())) return todayLocalIsoDate();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  });
  const [durationMinutes, setDurationMinutes] = useState(
    DURATION_OPTIONS.includes(durationFromCurrent as (typeof DURATION_OPTIONS)[number])
      ? durationFromCurrent
      : DEFAULT_SLOT_MINUTES,
  );
  const [slots, setSlots] = useState<Slot[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const minDate = todayLocalIsoDate();
  const maxDate = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 60);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }, []);

  useEffect(() => {
    setLoadingSlots(true);
    setSelectedSlot(null);
    setError(null);
    const { from, to } = dayRangeIso(date);
    apiFetch<{ slots: Slot[] }>(
      `/artists/${artistId}/slots?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&durationMinutes=${durationMinutes}&excludeSessionId=${encodeURIComponent(sessionId)}`,
    )
      .then((res) => setSlots(res.slots))
      .catch((err: Error) => {
        setSlots([]);
        setError(err.message);
      })
      .finally(() => setLoadingSlots(false));
  }, [artistId, date, durationMinutes, sessionId]);

  async function submit() {
    const token = getAccessToken();
    const slot = slots.find((s) => s.startsAt === selectedSlot);
    if (!token || !slot) return;
    setPending(true);
    setError(null);
    try {
      await apiFetch(`/sessions/${sessionId}/reschedule`, {
        method: 'PATCH',
        accessToken: token,
        body: JSON.stringify({ startsAt: slot.startsAt, endsAt: slot.endsAt }),
      });
      await onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nie udało się zmienić terminu');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mt-3 border border-paper-line bg-paper-soft/40 px-3 py-3">
      <p className="text-sm font-medium text-ink">Zmiana terminu</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">Data</span>
          <input
            type="date"
            min={minDate}
            max={maxDate}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="field-input"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">Czas trwania</span>
          <select
            value={durationMinutes}
            onChange={(e) => setDurationMinutes(Number(e.target.value))}
            className="field-input"
          >
            {DURATION_OPTIONS.map((m) => (
              <option key={m} value={m}>
                {m} min
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="mt-3">
        <span className="text-sm font-medium">Godzina</span>
        {loadingSlots ? (
          <p className="mt-1 text-xs text-ink-faint">Szukam wolnych godzin…</p>
        ) : slots.length === 0 ? (
          <p className="mt-1 text-xs text-ink-muted">Brak wolnych terminów w tym dniu.</p>
        ) : (
          <div className="mt-2 flex flex-wrap gap-2">
            {slots.map((s) => {
              const label = new Date(s.startsAt).toLocaleTimeString('pl-PL', {
                hour: '2-digit',
                minute: '2-digit',
              });
              const active = selectedSlot === s.startsAt;
              return (
                <button
                  key={s.startsAt}
                  type="button"
                  disabled={pending}
                  onClick={() => setSelectedSlot(s.startsAt)}
                  className={`chip ${active ? 'chip-active' : ''} disabled:opacity-45`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {error ? (
        <p className="alert mt-2 text-xs" role="alert">
          {error}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-primary btn-sm"
          disabled={pending || !selectedSlot}
          onClick={() => void submit()}
        >
          {pending ? 'Zapisuję…' : 'Zapisz nowy termin'}
        </button>
        <button type="button" className="btn-text text-xs" disabled={pending} onClick={onCancelEdit}>
          Anuluj edycję
        </button>
      </div>
    </div>
  );
}
