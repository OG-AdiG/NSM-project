'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import {
  DEPOSIT_PAYMENT_STATUS_LABELS,
  DepositPaymentStatus,
  SESSION_STATUS_LABELS,
  SESSION_TYPE_LABELS,
  SessionStatus,
  SessionType,
} from '@nsm/shared';
import { PageHero } from '@/components/page-hero';
import {
  SessionDocumentDto,
  SessionDocumentsPanel,
} from '@/components/session-documents';
import { SessionReschedulePanel } from '@/components/session-reschedule';
import { apiFetch, ApiError } from '@/lib/api';
import { getAccessToken, getStoredUser } from '@/lib/auth-storage';

type SessionRow = {
  id: string;
  artistId: string;
  startsAt: string;
  endsAt: string;
  status: SessionStatus;
  type: SessionType;
  sessionIndex: number;
  canPayDeposit?: boolean;
  canCancel?: boolean;
  canReschedule?: boolean;
  changeWindowHours?: number;
  changeDeadlineAt?: string | null;
  depositAmountPln?: number | null;
  depositExpiresAt?: string | null;
  depositStatus?: DepositPaymentStatus | null;
  depositPaidAt?: string | null;
  documents?: SessionDocumentDto[];
  documentsMissingCount?: number;
  documentsComplete?: boolean;
  artist?: {
    id?: string;
    artistProfile?: { displayName: string } | null;
    firstName: string | null;
    lastName: string | null;
  };
  client?: { firstName: string | null; lastName: string | null; email: string };
  submission?: { id: string; style: string; bodyPart: string } | null;
};

type PendingSubmission = {
  id: string;
  style: string;
  bodyPart: string;
  status: string;
  finalPricePln: number | null;
};

function ReservationsContent() {
  const router = useRouter();
  const search = useSearchParams();
  const depositFlash = search.get('deposit');
  const [items, setItems] = useState<SessionRow[]>([]);
  const [pendingSubs, setPendingSubs] = useState<PendingSubmission[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [rescheduleId, setRescheduleId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      router.replace('/logowanie');
      return;
    }
    const user = getStoredUser();
    setLoading(true);
    try {
      const data = await apiFetch<SessionRow[]>('/sessions', { accessToken: token });
      setItems(data);

      if (user?.role === 'CLIENT' || user?.role === 'ADMIN') {
        const subs = await apiFetch<PendingSubmission[]>('/submissions', { accessToken: token });
        const bookedIds = new Set(
          data.map((s) => s.submission?.id).filter((id): id is string => Boolean(id)),
        );
        setPendingSubs(subs.filter((s) => s.status === 'ACCEPTED' && !bookedIds.has(s.id)));
      } else {
        setPendingSubs([]);
      }
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    setRole(getStoredUser()?.role ?? null);
    load().catch((err: Error) => setError(err.message));
  }, [load]);

  async function act(id: string, action: 'cancel' | 'confirm' | 'complete') {
    const token = getAccessToken();
    if (!token) return;
    setBusy(id);
    setError(null);
    try {
      await apiFetch(`/sessions/${id}/${action}`, {
        method: 'PATCH',
        accessToken: token,
      });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Operacja nieudana');
    } finally {
      setBusy(null);
    }
  }

  async function payDeposit(id: string) {
    const token = getAccessToken();
    if (!token) return;
    setBusy(id);
    setError(null);
    try {
      const res = await apiFetch<{ url: string }>('/sessions/' + id + '/deposit/checkout', {
        method: 'POST',
        accessToken: token,
      });
      if (!res.url) throw new Error('Brak adresu płatności');
      window.location.href = res.url;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nie udało się rozpocząć płatności');
      setBusy(null);
    }
  }

  const empty = !loading && items.length === 0 && pendingSubs.length === 0;

  return (
    <main>
      <PageHero
        eyebrow="Terminy"
        title="Rezerwacje"
        description="Umów sesję po zaakceptowanej wycenie albo sprawdź już zaplanowane wizyty w studio."
        backHref="/zgloszenia"
        backLabel="← Panel zgłoszeń"
        actions={
          <>
            {pendingSubs.length > 0 ? (
              <a
                href="#do-umowienia"
                className="inline-flex items-center justify-center rounded-soft border border-white bg-white px-4 py-2.5 text-sm font-medium text-ink no-underline transition hover:bg-white/90"
              >
                Do umówienia ({pendingSubs.length})
              </a>
            ) : null}
            <Link
              href="/zgloszenia"
              className="inline-flex items-center justify-center rounded-soft border border-white/45 bg-transparent px-4 py-2.5 text-sm font-medium text-white transition hover:border-white hover:bg-white/10"
            >
              Moje zgłoszenia
            </Link>
          </>
        }
      />

      <div className="page-wide !pt-10">
        {depositFlash === 'success' ? (
          <p className="alert mb-6" role="status">
            Płatność przyjęta. Po potwierdzeniu Stripe rezerwacja pojawi się jako potwierdzona —
            odśwież listę za chwilę, jeśli status jeszcze się nie zmienił.
          </p>
        ) : null}
        {depositFlash === 'cancel' ? (
          <p className="alert mb-6" role="status">
            Płatność anulowana. Możesz wrócić i opłacić zadatek, zanim minie czas rezerwacji.
          </p>
        ) : null}

        {error ? (
          <p className="alert" role="alert">
            {error}
          </p>
        ) : null}

        {loading ? <p className="lede">Ładowanie…</p> : null}

        {empty ? (
          <div className="py-16 text-center">
            <p className="font-display text-2xl text-ink">Brak rezerwacji</p>
            <p className="mx-auto mt-2 max-w-sm text-sm text-ink-muted">
              Gdy zaakceptujesz wycenę, tu pojawi się termin do umówienia albo potwierdzona sesja.
            </p>
            <Link href="/zgloszenia" className="btn-primary mt-6 inline-flex">
              Przejdź do zgłoszeń
            </Link>
          </div>
        ) : null}

        {!loading && pendingSubs.length > 0 ? (
          <section id="do-umowienia" className="scroll-mt-24">
            <h2 className="section-title">Do umówienia</h2>
            <p className="mt-1 text-sm text-ink-muted">
              Wycena zaakceptowana — wybierz termin w zgłoszeniu.
            </p>
            <ul className="mt-5">
              {pendingSubs.map((s) => (
                <li key={s.id} className="border-b border-paper-line first:border-t">
                  <div className="flex flex-wrap items-center justify-between gap-3 py-5">
                    <div>
                      <p className="font-display text-xl text-ink">
                        {s.style}
                        <span className="text-ink-faint"> · </span>
                        {s.bodyPart}
                      </p>
                      <p className="mt-1 text-xs text-ink-faint">
                        Do umówienia
                        {s.finalPricePln != null ? ` · ${s.finalPricePln} zł` : ''}
                      </p>
                    </div>
                    <Link href={`/zgloszenia/${s.id}`} className="btn-primary btn-sm">
                      Umów termin
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {!loading && items.length > 0 ? (
          <section className={pendingSubs.length > 0 ? 'mt-12' : 'mt-10'}>
            <h2 className="section-title">Zaplanowane sesje</h2>
            <ul className="mt-5">
              {items.map((s) => {
                const artist =
                  s.artist?.artistProfile?.displayName ||
                  [s.artist?.firstName, s.artist?.lastName].filter(Boolean).join(' ') ||
                  '—';
                const client =
                  [s.client?.firstName, s.client?.lastName].filter(Boolean).join(' ') ||
                  s.client?.email ||
                  '—';
                return (
                  <li key={s.id} className="border-b border-paper-line first:border-t">
                    <div className="flex flex-col gap-4 py-5 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-display text-xl text-ink">
                            {SESSION_TYPE_LABELS[s.type]} #{s.sessionIndex}
                          </p>
                          <span className="status-pill">{SESSION_STATUS_LABELS[s.status]}</span>
                        </div>
                        <p className="mt-2 text-sm text-ink">
                          {new Date(s.startsAt).toLocaleString('pl-PL')} –{' '}
                          {new Date(s.endsAt).toLocaleTimeString('pl-PL', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </p>
                        <p className="mt-1 text-xs text-ink-faint">
                          {role === 'CLIENT' ? `Artysta: ${artist}` : `Klient: ${client}`}
                          {s.submission ? ` · ${s.submission.style} / ${s.submission.bodyPart}` : ''}
                        </p>
                        {s.status === 'AWAITING_DEPOSIT' && s.depositAmountPln != null ? (
                          <p className="mt-2 text-sm text-ink">
                            Zadatek: <strong>{s.depositAmountPln} zł</strong>
                            {s.depositExpiresAt
                              ? ` · wpłać do ${new Date(s.depositExpiresAt).toLocaleString('pl-PL')}`
                              : ''}
                            {s.depositStatus
                              ? ` · ${DEPOSIT_PAYMENT_STATUS_LABELS[s.depositStatus]}`
                              : ''}
                          </p>
                        ) : null}
                        {s.status === 'CONFIRMED' && s.depositPaidAt ? (
                          <p className="mt-2 text-xs text-ink-faint">
                            Zadatek opłacony {new Date(s.depositPaidAt).toLocaleString('pl-PL')}
                          </p>
                        ) : null}
                        {s.status === 'CONFIRMED' && (s.documentsMissingCount ?? 0) > 0 ? (
                          <p className="mt-2 text-xs text-ink-muted">
                            Dokumenty: brakuje {s.documentsMissingCount} (nie blokuje sesji)
                          </p>
                        ) : null}
                        {s.status === 'CONFIRMED' &&
                        role === 'CLIENT' &&
                        !s.canCancel &&
                        s.changeDeadlineAt ? (
                          <p className="mt-2 text-xs text-ink-muted">
                            Samodzielna zmiana/odwołanie była możliwa do{' '}
                            {new Date(s.changeDeadlineAt).toLocaleString('pl-PL')} (okno{' '}
                            {s.changeWindowHours ?? 48} h). Skontaktuj się ze studiem.
                          </p>
                        ) : null}
                        {s.submission ? (
                          <Link
                            href={`/zgloszenia/${s.submission.id}`}
                            className="link mt-2 inline-block text-xs"
                          >
                            Zgłoszenie
                          </Link>
                        ) : null}
                        {rescheduleId === s.id ? (
                          <SessionReschedulePanel
                            sessionId={s.id}
                            artistId={s.artistId}
                            currentStartsAt={s.startsAt}
                            currentEndsAt={s.endsAt}
                            onCancelEdit={() => setRescheduleId(null)}
                            onDone={async () => {
                              setRescheduleId(null);
                              await load();
                            }}
                          />
                        ) : null}
                        {s.documents &&
                        s.documents.length > 0 &&
                        (s.status === 'CONFIRMED' ||
                          s.status === 'AWAITING_DEPOSIT' ||
                          s.status === 'COMPLETED') ? (
                          <SessionDocumentsPanel
                            sessionId={s.id}
                            documents={s.documents}
                            role={role}
                            highlight={s.status === 'CONFIRMED'}
                            editable={
                              s.status === 'CONFIRMED' || s.status === 'AWAITING_DEPOSIT'
                            }
                            onChanged={load}
                          />
                        ) : null}
                      </div>
                      <div className="flex flex-wrap gap-3">
                        {s.canPayDeposit ? (
                          <button
                            type="button"
                            disabled={busy === s.id}
                            onClick={() => void payDeposit(s.id)}
                            className="btn-primary btn-sm"
                          >
                            {busy === s.id ? 'Przekierowuję…' : 'Zapłać zadatek'}
                          </button>
                        ) : null}
                        {s.canReschedule ? (
                          <button
                            type="button"
                            disabled={busy === s.id}
                            onClick={() =>
                              setRescheduleId((cur) => (cur === s.id ? null : s.id))
                            }
                            className="btn-text text-xs"
                          >
                            {rescheduleId === s.id ? 'Zamknij zmianę' : 'Zmień termin'}
                          </button>
                        ) : null}
                        {s.canCancel ? (
                          <button
                            type="button"
                            disabled={busy === s.id}
                            onClick={() => void act(s.id, 'cancel')}
                            className="btn-danger text-xs"
                          >
                            Anuluj
                          </button>
                        ) : null}
                        {role === 'ADMIN' && s.status === 'AWAITING_DEPOSIT' ? (
                          <button
                            type="button"
                            disabled={busy === s.id}
                            onClick={() => void act(s.id, 'confirm')}
                            className="btn-text text-xs"
                            title="Awaryjne potwierdzenie bez Stripe"
                          >
                            Potwierdź (admin)
                          </button>
                        ) : null}
                        {(role === 'ARTIST' || role === 'ADMIN') && s.status === 'CONFIRMED' ? (
                          <button
                            type="button"
                            disabled={busy === s.id}
                            onClick={() => void act(s.id, 'complete')}
                            className="btn-text text-xs"
                          >
                            Zakończ
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
      </div>
    </main>
  );
}

export default function ReservationsPage() {
  return (
    <Suspense fallback={<main className="page-wide"><p className="lede">Ładowanie…</p></main>}>
      <ReservationsContent />
    </Suspense>
  );
}
