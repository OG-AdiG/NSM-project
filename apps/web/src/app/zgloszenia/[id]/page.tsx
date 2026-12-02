'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import {
  COLOR_MODE_LABELS,
  ColorMode,
  MESSAGE_ATTACHMENT,
  REFERENCE_PHOTO,
  SUBMISSION_STATUS_LABELS,
  SubmissionStatus,
} from '@nsm/shared';
import { BookingPanel } from '@/components/booking-panel';
import { useNotifications } from '@/components/notifications-provider';
import { apiFetch, ApiError } from '@/lib/api';
import { getAccessToken, getStoredUser, StoredUser } from '@/lib/auth-storage';
import { notifyLiveRefresh, useLivePoll } from '@/lib/live-refresh';

type Photo = {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  url: string | null;
};

type ArtistOption = {
  userId: string;
  displayName: string;
};

type MessageAttachment = {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  url: string | null;
  createdAt: string;
};

type Message = {
  id: string;
  body: string;
  system: boolean;
  createdAt: string;
  author: {
    id: string;
    firstName: string | null;
    lastName: string | null;
    role: string;
    email: string;
  };
  attachments?: MessageAttachment[];
};

/** Stare systemowe wiadomości bywały jednym blokiem — rozbijamy na kroki w UI. */
function systemEventLines(body: string): string[] {
  const cleaned = body.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const parts = cleaned
    .split(/(?<=[.!?])\s+(?=[A-ZĄĆĘŁŃÓŚŹŻ0-9])/)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : [cleaned];
}

function formatChatTime(iso: string) {
  return new Date(iso).toLocaleString('pl-PL', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function authorInitials(first: string | null, last: string | null, email: string) {
  const a = (first?.[0] || '').toUpperCase();
  const b = (last?.[0] || '').toUpperCase();
  if (a || b) return `${a}${b}` || a || b;
  return email.slice(0, 1).toUpperCase();
}

type SubmissionDetail = {
  id: string;
  description: string;
  bodyPart: string;
  size: string;
  style: string;
  colorMode: ColorMode;
  status: SubmissionStatus;
  createdAt: string;
  estimateMinPln: number | null;
  estimateMaxPln: number | null;
  finalPricePln: number | null;
  sessionCount: number | null;
  quoteNote: string | null;
  rejectionReason: string | null;
  preferredDate: string | null;
  preferredSlotStart: string | null;
  preferredSlotEnd: string | null;
  preferredTimeNote: string | null;
  preferredArtistId?: string | null;
  preferredArtist?: {
    id: string;
    artistProfile?: { displayName: string } | null;
    firstName: string | null;
    lastName: string | null;
  } | null;
  client?: {
    id: string;
    email: string;
    firstName: string | null;
    lastName: string | null;
  } | null;
  photos: Photo[];
  allowedStatuses: SubmissionStatus[];
  canDelete: boolean;
  canHardDelete: boolean;
  canArchive: boolean;
  canEditPhotos: boolean;
  canAssignArtist: boolean;
  canQuote: boolean;
  canReject: boolean;
  canMessage: boolean;
  isArchived: boolean;
};

const ACCEPT = REFERENCE_PHOTO.allowedMimeTypes.join(',');
const MAX_MB = Math.round(REFERENCE_PHOTO.maxBytes / (1024 * 1024));

const STATUS_ACTION_LABEL: Partial<Record<SubmissionStatus, string>> = {
  CANCELLED: 'Anuluj',
  ACCEPTED: 'Akceptuj wycenę',
  COMPLETED: 'Oznacz jako zrealizowane',
  NEW: 'Przywróć jako nowe',
};

export default function SubmissionDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { badge, markSubmissionSeen } = useNotifications();
  const [user, setUser] = useState<StoredUser | null>(null);
  const [item, setItem] = useState<SubmissionDetail | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [artists, setArtists] = useState<ArtistOption[]>([]);
  const [assignId, setAssignId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [successFlash, setSuccessFlash] = useState<string | null>(null);
  const [quoteSent, setQuoteSent] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pending, setPending] = useState(false);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chatThreadRef = useRef<HTMLDivElement | null>(null);

  const [quotePrice, setQuotePrice] = useState('');
  const [quoteSessions, setQuoteSessions] = useState('1');
  const [quoteNote, setQuoteNote] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [messageBody, setMessageBody] = useState('');
  const [messageFiles, setMessageFiles] = useState<File[]>([]);
  const [messagePreviews, setMessagePreviews] = useState<string[]>([]);
  const messageFileInputRef = useRef<HTMLInputElement | null>(null);

  function showSuccess(message: string) {
    setSuccessFlash(message);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setSuccessFlash(null), 4500);
  }

  useEffect(() => {
    return () => {
      if (flashTimer.current) clearTimeout(flashTimer.current);
    };
  }, []);

  useEffect(() => {
    return () => {
      messagePreviews.forEach((url) => URL.revokeObjectURL(url));
    };
    // tylko przy odmontowaniu
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const load = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      router.replace('/logowanie');
      return;
    }
    const [data, msgs] = await Promise.all([
      apiFetch<SubmissionDetail>(`/submissions/${id}`, { accessToken: token }),
      apiFetch<Message[]>(`/submissions/${id}/messages`, { accessToken: token }).catch(() => []),
    ]);
    setItem(data);
    setMessages(msgs);
    setAssignId(data.preferredArtist?.id ?? data.preferredArtistId ?? '');
    if (data.finalPricePln != null) setQuotePrice(String(data.finalPricePln));
    else if (data.estimateMaxPln != null) setQuotePrice(String(data.estimateMaxPln));
    if (data.sessionCount != null) setQuoteSessions(String(data.sessionCount));
    if (data.quoteNote) setQuoteNote(data.quoteNote);
  }, [id, router]);

  useEffect(() => {
    setUser(getStoredUser());
    load().catch((err: Error) => setError(err.message));
  }, [load]);

  useEffect(() => {
    if (!id || !item) return;
    void markSubmissionSeen(id);
  }, [id, item?.id, markSubmissionSeen, messages.length]);

  useEffect(() => {
    const el = chatThreadRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages]);

  const liveRefresh = useCallback(async () => {
    const token = getAccessToken();
    if (!token || !id) return;
    const [data, msgs] = await Promise.all([
      apiFetch<SubmissionDetail>(`/submissions/${id}`, { accessToken: token }),
      apiFetch<Message[]>(`/submissions/${id}/messages`, { accessToken: token }),
    ]);
    setItem(data);
    setMessages((prev) => {
      if (
        prev.length === msgs.length &&
        prev.every(
          (m, i) =>
            m.id === msgs[i]?.id &&
            m.body === msgs[i]?.body &&
            (m.attachments?.length ?? 0) === (msgs[i]?.attachments?.length ?? 0),
        )
      ) {
        return prev;
      }
      return msgs;
    });
  }, [id]);

  useLivePoll(liveRefresh, { intervalMs: 1500, enabled: Boolean(id), key: id });

  useEffect(() => {
    if (user?.role !== 'ADMIN') return;
    apiFetch<ArtistOption[]>('/artists')
      .then(setArtists)
      .catch(() => setArtists([]));
  }, [user?.role]);

  async function onStatus(next: SubmissionStatus) {
    if (!item) return;
    const token = getAccessToken();
    if (!token) return;
    setPending(true);
    setActionError(null);
    try {
      const updated = await apiFetch<SubmissionDetail>(`/submissions/${item.id}/status`, {
        method: 'PATCH',
        accessToken: token,
        body: JSON.stringify({ status: next }),
      });
      setItem(updated);
      await load();
      notifyLiveRefresh({ scope: 'submission' });
      if (next === 'ACCEPTED') {
        router.push('/rezerwacje');
      }
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Nie udało się zmienić statusu');
    } finally {
      setPending(false);
    }
  }

  async function onQuote(e: FormEvent) {
    e.preventDefault();
    if (!item) return;
    const token = getAccessToken();
    if (!token) return;
    const finalPricePln = Number(quotePrice);
    if (!Number.isFinite(finalPricePln) || finalPricePln < 50) {
      setActionError('Podaj poprawną cenę (min. 50 zł)');
      return;
    }
    setPending(true);
    setActionError(null);
    try {
      const sessions = Number(quoteSessions) || 1;
      const updated = await apiFetch<SubmissionDetail>(`/submissions/${item.id}/quote`, {
        method: 'POST',
        accessToken: token,
        body: JSON.stringify({
          finalPricePln,
          sessionCount: sessions,
          quoteNote: quoteNote.trim() || undefined,
          estimateMinPln: item.estimateMinPln ?? undefined,
          estimateMaxPln: item.estimateMaxPln ?? undefined,
        }),
      });
      setItem(updated);
      setQuoteSent(true);
      showSuccess(`Wycena ${finalPricePln} zł wysłana do klienta.`);
      await load();
      notifyLiveRefresh({ scope: 'submission' });
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Nie udało się wystawić wyceny');
    } finally {
      setPending(false);
    }
  }

  async function onReject(e: FormEvent) {
    e.preventDefault();
    if (!item) return;
    const token = getAccessToken();
    if (!token) return;
    if (rejectReason.trim().length < 5) {
      setActionError('Podaj powód odrzucenia (min. 5 znaków)');
      return;
    }
    setPending(true);
    setActionError(null);
    try {
      const updated = await apiFetch<SubmissionDetail>(`/submissions/${item.id}/reject`, {
        method: 'POST',
        accessToken: token,
        body: JSON.stringify({ reason: rejectReason.trim() }),
      });
      setItem(updated);
      setRejectReason('');
      await load();
      notifyLiveRefresh({ scope: 'submission' });
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Nie udało się odrzucić');
    } finally {
      setPending(false);
    }
  }

  async function onAssign() {
    if (!item) return;
    const token = getAccessToken();
    if (!token) return;
    setPending(true);
    setActionError(null);
    try {
      const updated = await apiFetch<SubmissionDetail>(`/submissions/${item.id}/assign`, {
        method: 'PATCH',
        accessToken: token,
        body: JSON.stringify({ preferredArtistId: assignId || null }),
      });
      setItem(updated);
      notifyLiveRefresh({ scope: 'submission' });
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Nie udało się przypisać artysty');
    } finally {
      setPending(false);
    }
  }

  async function onRestore() {
    if (!item) return;
    const token = getAccessToken();
    if (!token) return;
    setPending(true);
    setActionError(null);
    try {
      const updated = await apiFetch<SubmissionDetail>(`/submissions/${item.id}/restore`, {
        method: 'POST',
        accessToken: token,
      });
      setItem(updated);
      notifyLiveRefresh({ scope: 'submission' });
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Nie udało się przywrócić');
    } finally {
      setPending(false);
    }
  }

  async function onRemove(mode: 'hard' | 'archive') {
    if (!item) return;
    const ok =
      mode === 'archive'
        ? confirm(
            'Usunąć zgłoszenie? Trafi do archiwum — stamtąd możesz je przywrócić albo usunąć na zawsze.',
          )
        : confirm(
            'Trwale usunąć zgłoszenie z archiwum wraz ze zdjęciami? Tej operacji nie cofniesz.',
          );
    if (!ok) return;
    const token = getAccessToken();
    if (!token) return;
    setPending(true);
    setActionError(null);
    try {
      await apiFetch(`/submissions/${item.id}?mode=${mode}`, {
        method: 'DELETE',
        accessToken: token,
      });
      router.push('/zgloszenia');
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Nie udało się wykonać operacji');
      setPending(false);
    }
  }

  function clearMessageFiles() {
    setMessagePreviews((prev) => {
      prev.forEach((url) => URL.revokeObjectURL(url));
      return [];
    });
    setMessageFiles([]);
    if (messageFileInputRef.current) messageFileInputRef.current.value = '';
  }

  function onPickMessageFiles(list: FileList | null) {
    if (!list?.length) return;
    setActionError(null);
    const next: File[] = [...messageFiles];
    const nextPreviews: string[] = [...messagePreviews];
    for (const file of Array.from(list)) {
      if (next.length >= MESSAGE_ATTACHMENT.maxFiles) {
        setActionError(`Można dołączyć max ${MESSAGE_ATTACHMENT.maxFiles} zdjęć`);
        break;
      }
      if (!(MESSAGE_ATTACHMENT.allowedMimeTypes as readonly string[]).includes(file.type)) {
        setActionError('Dozwolone typy: JPEG, PNG, WebP');
        continue;
      }
      if (file.size > MESSAGE_ATTACHMENT.maxBytes) {
        setActionError(
          `Plik jest za duży (max ${Math.round(MESSAGE_ATTACHMENT.maxBytes / (1024 * 1024))} MB)`,
        );
        continue;
      }
      next.push(file);
      nextPreviews.push(URL.createObjectURL(file));
    }
    setMessageFiles(next);
    setMessagePreviews(nextPreviews);
    if (messageFileInputRef.current) messageFileInputRef.current.value = '';
  }

  function removeMessageFile(index: number) {
    setMessageFiles((prev) => prev.filter((_, i) => i !== index));
    setMessagePreviews((prev) => {
      const url = prev[index];
      if (url) URL.revokeObjectURL(url);
      return prev.filter((_, i) => i !== index);
    });
  }

  async function onSendMessage(e: FormEvent) {
    e.preventDefault();
    if (!item) return;
    const text = messageBody.trim();
    if (!text && messageFiles.length === 0) return;
    const token = getAccessToken();
    if (!token) return;
    setPending(true);
    setActionError(null);
    try {
      const form = new FormData();
      form.append('body', text);
      for (const file of messageFiles) {
        form.append('files', file);
      }
      const msg = await apiFetch<Message>(`/submissions/${item.id}/messages`, {
        method: 'POST',
        accessToken: token,
        body: form,
      });
      setMessages((prev) => [...prev, msg]);
      setMessageBody('');
      clearMessageFiles();
      notifyLiveRefresh({ scope: 'messages' });
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Nie udało się wysłać wiadomości');
    } finally {
      setPending(false);
    }
  }

  async function onUpload(list: FileList | null) {
    if (!list?.length || !item) return;
    setActionError(null);
    const token = getAccessToken();
    if (!token) {
      router.replace('/logowanie');
      return;
    }
    const remaining = REFERENCE_PHOTO.maxFiles - item.photos.length;
    if (remaining <= 0) {
      setActionError(`Można dodać maksymalnie ${REFERENCE_PHOTO.maxFiles} zdjęć`);
      return;
    }
    setUploading(true);
    try {
      let uploaded = 0;
      for (const file of Array.from(list)) {
        if (uploaded >= remaining) break;
        if (!(REFERENCE_PHOTO.allowedMimeTypes as readonly string[]).includes(file.type)) {
          setActionError('Dozwolone typy: JPEG, PNG, WebP');
          continue;
        }
        if (file.size > REFERENCE_PHOTO.maxBytes) {
          setActionError(`Plik „${file.name}” przekracza ${MAX_MB} MB`);
          continue;
        }
        const form = new FormData();
        form.append('file', file);
        await apiFetch(`/submissions/${item.id}/photos`, {
          method: 'POST',
          accessToken: token,
          body: form,
        });
        uploaded += 1;
      }
      await load();
      notifyLiveRefresh({ scope: 'submission' });
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Nie udało się dodać zdjęcia');
    } finally {
      setUploading(false);
    }
  }

  async function onRemovePhoto(photoId: string) {
    if (!item) return;
    setActionError(null);
    const token = getAccessToken();
    if (!token) return;
    try {
      await apiFetch(`/submissions/${item.id}/photos/${photoId}`, {
        method: 'DELETE',
        accessToken: token,
      });
      await load();
      notifyLiveRefresh({ scope: 'submission' });
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Nie udało się usunąć zdjęcia');
    }
  }

  if (error) {
    return (
      <main className="page-wide">
        <p className="alert">{error}</p>
        <Link href="/zgloszenia" className="btn-text mt-4">
          Wróć do listy
        </Link>
      </main>
    );
  }

  if (!item) {
    return (
      <main className="page-wide">
        <p className="lede">Ładowanie…</p>
      </main>
    );
  }

  const artistName =
    item.preferredArtist?.artistProfile?.displayName ||
    [item.preferredArtist?.firstName, item.preferredArtist?.lastName].filter(Boolean).join(' ') ||
    'Bez preferencji';
  const clientName =
    [item.client?.firstName, item.client?.lastName].filter(Boolean).join(' ') ||
    item.client?.email ||
    '—';
  const showClient = user?.role === 'ARTIST' || user?.role === 'ADMIN';
  const created = new Date(item.createdAt).toLocaleDateString('pl-PL', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const preferredDate = item.preferredDate
    ? new Date(item.preferredDate).toLocaleDateString('pl-PL')
    : null;
  const preferredSlot = item.preferredSlotStart
    ? `${new Date(item.preferredSlotStart).toLocaleTimeString('pl-PL', {
        hour: '2-digit',
        minute: '2-digit',
      })}${
        item.preferredSlotEnd
          ? `–${new Date(item.preferredSlotEnd).toLocaleTimeString('pl-PL', {
              hour: '2-digit',
              minute: '2-digit',
            })}`
          : ''
      }`
    : null;

  return (
    <main>
      <div className="border-b border-paper-line bg-paper-pure">
        <div className="page-wide !py-8">
          <Link href="/zgloszenia" className="back-link">
            ← Lista zgłoszeń
          </Link>
          <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-4xl tracking-tight text-ink sm:text-5xl">
                  {item.style}
                </h1>
                <span
                  className={`status-pill ${
                    item.status === 'ACCEPTED' || item.status === 'QUOTED'
                      ? 'status-pill-strong'
                      : ''
                  }`}
                >
                  {SUBMISSION_STATUS_LABELS[item.status]}
                </span>
                {item.isArchived ? <span className="status-pill">Archiwum</span> : null}
              </div>
              <p className="mt-2 text-lg text-ink-muted">{item.bodyPart}</p>
              <p className="mt-2 text-sm text-ink-faint">Utworzono {created}</p>
            </div>
            {!item.isArchived && item.allowedStatuses.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {item.allowedStatuses.map((s) => (
                  <button
                    key={s}
                    type="button"
                    disabled={pending}
                    onClick={() => void onStatus(s)}
                    className="btn-ghost"
                  >
                    {STATUS_ACTION_LABEL[s] ?? SUBMISSION_STATUS_LABELS[s]}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          {actionError ? (
            <p className="alert mt-5" role="alert">
              {actionError}
            </p>
          ) : null}
        </div>
      </div>

      {successFlash ? (
        <div className="toast-success" role="status" aria-live="polite">
          <p className="font-medium">Gotowe</p>
          <p className="mt-1 text-white/75">{successFlash}</p>
        </div>
      ) : null}

      <div className="page-wide !pt-8 space-y-6">
      <section className="section-card">
        <h2 className="section-title">Szczegóły</h2>
        <p className="mt-4 whitespace-pre-wrap text-[15px] leading-relaxed text-ink">
          {item.description}
        </p>
        <dl className="mt-8 grid gap-5 sm:grid-cols-2">
          <div>
            <dt className="text-xs uppercase tracking-[0.08em] text-ink-faint">Rozmiar</dt>
            <dd className="mt-1.5 text-sm text-ink">{item.size}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-[0.08em] text-ink-faint">Kolor</dt>
            <dd className="mt-1.5 text-sm text-ink">{COLOR_MODE_LABELS[item.colorMode]}</dd>
          </div>
          {showClient && item.client ? (
            <div>
              <dt className="text-xs uppercase tracking-[0.08em] text-ink-faint">Klient</dt>
              <dd className="mt-1.5 text-sm text-ink">
                {clientName}
                <span className="mt-0.5 block text-ink-faint">{item.client.email}</span>
              </dd>
            </div>
          ) : null}
          <div>
            <dt className="text-xs uppercase tracking-[0.08em] text-ink-faint">Artysta</dt>
            <dd className="mt-1.5 text-sm text-ink">{artistName}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-[0.08em] text-ink-faint">Preferowany termin</dt>
            <dd className="mt-1.5 text-sm text-ink">
              {preferredDate || preferredSlot
                ? [preferredDate, preferredSlot].filter(Boolean).join(' · ')
                : '—'}
              {item.preferredTimeNote ? (
                <span className="mt-1 block text-ink-muted">{item.preferredTimeNote}</span>
              ) : null}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-[0.08em] text-ink-faint">Widełki</dt>
            <dd className="mt-1.5 text-sm text-ink">
              {item.estimateMinPln != null && item.estimateMaxPln != null
                ? `${item.estimateMinPln}–${item.estimateMaxPln} zł`
                : '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-[0.08em] text-ink-faint">Wycena</dt>
            <dd className="mt-1.5 text-sm text-ink">
              {item.finalPricePln != null ? `${item.finalPricePln} zł` : 'Brak wyceny'}
              {item.sessionCount != null ? ` · ${item.sessionCount} sesji` : ''}
            </dd>
          </div>
        </dl>
        {item.quoteNote ? (
          <div className="mt-6 rounded-soft border border-paper-line bg-paper-soft/60 px-4 py-3">
            <p className="text-xs uppercase tracking-[0.08em] text-ink-faint">Notatka do wyceny</p>
            <p className="mt-2 whitespace-pre-wrap text-sm text-ink-muted">{item.quoteNote}</p>
          </div>
        ) : null}
        {item.rejectionReason ? (
          <div className="mt-6 rounded-soft border border-paper-line bg-paper-soft/60 px-4 py-3">
            <p className="text-xs uppercase tracking-[0.08em] text-ink-faint">Powód odrzucenia</p>
            <p className="mt-2 whitespace-pre-wrap text-sm text-ink">{item.rejectionReason}</p>
          </div>
        ) : null}
      </section>

      <section className="section-card">
        <h2 className="section-title">
          Zdjęcia referencyjne
          <span className="ml-2 font-sans text-ink-faint">
            {item.photos.length}/{REFERENCE_PHOTO.maxFiles}
          </span>
        </h2>
        {item.photos.length > 0 ? (
          <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {item.photos.map((p) => (
              <li key={p.id} className="flex flex-col gap-2">
                {p.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={p.url}
                    alt={p.fileName}
                    className="aspect-square w-full rounded-soft bg-paper-soft object-cover"
                  />
                ) : (
                  <div className="flex aspect-square items-center justify-center rounded-soft bg-paper-soft text-xs text-ink-faint">
                    Brak podglądu
                  </div>
                )}
                {item.canEditPhotos ? (
                  <button
                    type="button"
                    onClick={() => void onRemovePhoto(p.id)}
                    className="btn-danger text-xs"
                  >
                    Usuń
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-ink-muted">Brak zdjęć.</p>
        )}
        {item.canEditPhotos && item.photos.length < REFERENCE_PHOTO.maxFiles ? (
          <div className="mt-4">
            <input
              type="file"
              accept={ACCEPT}
              multiple
              disabled={uploading}
              onChange={(e) => {
                void onUpload(e.target.files);
                e.target.value = '';
              }}
              className="file-input"
            />
            <p className="mt-2 text-xs text-ink-faint">Do {MAX_MB} MB na plik.</p>
          </div>
        ) : null}
      </section>

      <div id="rezerwacja" className="scroll-mt-24 space-y-3">
        <BookingPanel
          submissionId={item.id}
          artistId={item.preferredArtist?.id ?? item.preferredArtistId}
          status={item.status}
          preferredDate={item.preferredDate}
          preferredSlotStart={item.preferredSlotStart}
        />

        {(() => {
          const subReasons = new Set(badge?.submissions.byId[item.id]?.reasons ?? []);
          for (const [key, row] of Object.entries(badge?.reservations.byId ?? {})) {
            if (!row.actionRequired) continue;
            if (key === `book:${item.id}` || row.submissionId === item.id) {
              row.reasons.forEach((r) => subReasons.add(r));
            }
          }
          const banners: Array<{
            key: string;
            title: string;
            body: string;
            href?: string;
            label?: string;
          }> = [];
          if (subReasons.has('book')) {
            banners.push({
              key: 'book',
              title: 'Umów termin',
              body: 'Wycena zaakceptowana — wybierz slot powyżej, żeby zarezerwować sesję.',
              href: '#rezerwacja',
              label: 'Przejdź do rezerwacji',
            });
          }
          if (subReasons.has('deposit')) {
            banners.push({
              key: 'deposit',
              title: 'Opłać zadatek',
              body: 'Termin czeka na wpłatę. Bez zadatku slot zwolni się automatycznie — zapłać przy sesji powyżej albo w Rezerwacjach.',
              href: '#rezerwacja',
              label: 'Zapłać zadatek',
            });
          }
          if (subReasons.has('docs')) {
            banners.push({
              key: 'docs',
              title: 'Dokumenty do uzupełnienia',
              body: 'Podpisz zgodę i ankietę zdrowotną przed sesją — znajdziesz je w Rezerwacjach. Po wgraniu online artysta musi je zaakceptować.',
              href: '/rezerwacje',
              label: 'Uzupełnij dokumenty',
            });
          }
          if (subReasons.has('docs_review')) {
            banners.push({
              key: 'docs_review',
              title: 'Dokumenty do weryfikacji',
              body: 'Klient wgrał zgodę lub ankietę online — potwierdź albo odrzuć w Rezerwacjach.',
              href: '/rezerwacje',
              label: 'Przejrzyj dokumenty',
            });
          }
          if (subReasons.has('docs_receive')) {
            banners.push({
              key: 'docs_receive',
              title: 'Dokumenty na miejscu',
              body: 'Klient oznaczył dokumenty do podpisania w studio — potwierdź odbiór w Rezerwacjach.',
              href: '/rezerwacje',
              label: 'Otwórz rezerwacje',
            });
          }
          if (subReasons.has('complete')) {
            banners.push({
              key: 'complete',
              title: 'Sesja do zakończenia',
              body: 'Termin już minął — oznacz sesję jako zakończoną w sekcji Rezerwacja terminu powyżej.',
              href: '#rezerwacja',
              label: 'Przejdź do terminów',
            });
          }
          if (banners.length === 0) return null;
          return (
            <div className="flex flex-col gap-3">
              {banners.map((b) => (
                <section key={b.key} className="section-card success-banner" role="status">
                  <p className="section-title">{b.title}</p>
                  <p className="mt-2 text-sm text-ink-muted">{b.body}</p>
                  {b.href && b.label ? (
                    b.href.startsWith('#') ? (
                      <a href={b.href} className="btn-primary mt-4 inline-flex no-underline">
                        {b.label}
                      </a>
                    ) : (
                      <Link href={b.href} className="btn-primary mt-4 inline-flex no-underline">
                        {b.label}
                      </Link>
                    )
                  ) : null}
                </section>
              ))}
            </div>
          );
        })()}
      </div>

      {item.canQuote ? (
        <section className="section-card">
          <h2 className="section-title">Wycena</h2>
          <form onSubmit={onQuote} className="mt-4 flex max-w-md flex-col gap-3">
            <label className="field">
              <span className="field-label">Cena ostateczna (zł)</span>
              <input
                type="number"
                min={50}
                required
                value={quotePrice}
                onChange={(e) => setQuotePrice(e.target.value)}
                className="field-input"
                disabled={pending}
              />
            </label>
            <label className="field">
              <span className="field-label">Liczba sesji</span>
              <input
                type="number"
                min={1}
                max={20}
                value={quoteSessions}
                onChange={(e) => setQuoteSessions(e.target.value)}
                className="field-input"
                disabled={pending}
              />
            </label>
            <label className="field">
              <span className="field-label">Notatka dla klienta</span>
              <textarea
                rows={3}
                value={quoteNote}
                onChange={(e) => setQuoteNote(e.target.value)}
                className="field-input"
                disabled={pending}
              />
            </label>
            <button type="submit" disabled={pending} className="btn-primary self-start">
              {pending ? 'Wysyłanie wyceny…' : 'Wyślij wycenę'}
            </button>
          </form>
        </section>
      ) : quoteSent || item.status === 'QUOTED' ? (
        <section className="section-card success-banner" role="status">
          <p className="section-title">
            {user?.role === 'CLIENT' ? 'Wycena gotowa' : 'Wycena wysłana'}
          </p>
          <p className="mt-3 font-display text-3xl tracking-tight text-ink">
            {item.finalPricePln != null ? `${item.finalPricePln} zł` : 'Zapisano'}
            {item.sessionCount != null ? (
              <span className="ml-2 text-lg text-ink-muted">
                · {item.sessionCount} {item.sessionCount === 1 ? 'sesja' : 'sesji'}
              </span>
            ) : null}
          </p>
          <p className="mt-2 text-sm text-ink-muted">
            {user?.role === 'CLIENT'
              ? 'Zaakceptuj wycenę, żeby umówić termin, albo napisz pytanie w wiadomościach.'
              : 'Klient dostał wycenę i może ją zaakceptować albo napisać w wiadomościach.'}
          </p>
          {user?.role === 'CLIENT' && item.allowedStatuses.includes('ACCEPTED') ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => void onStatus('ACCEPTED')}
              className="btn-primary mt-4"
            >
              {pending ? 'Akceptowanie…' : 'Akceptuj wycenę'}
            </button>
          ) : null}
        </section>
      ) : null}

      {item.canReject ? (
        <section className="section-card">
          <h2 className="section-title">Odrzucenie</h2>
          <form onSubmit={onReject} className="mt-4 flex max-w-md flex-col gap-3">
            <label className="field">
              <span className="field-label">Powód (trafi do wątku i e-maila)</span>
              <textarea
                required
                minLength={5}
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                className="field-input"
              />
            </label>
            <button type="submit" disabled={pending} className="btn-ghost self-start">
              Odrzuć zgłoszenie
            </button>
          </form>
        </section>
      ) : null}

      {item.canAssignArtist ? (
        <section className="section-card">
          <h2 className="section-title">Przypisz artystę</h2>
          <div className="mt-4 flex max-w-lg flex-wrap gap-2">
            <select
              value={assignId}
              onChange={(e) => setAssignId(e.target.value)}
              className="field-input min-w-[12rem] flex-1"
            >
              <option value="">Bez przypisania</option>
              {artists.map((a) => (
                <option key={a.userId} value={a.userId}>
                  {a.displayName}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={pending}
              onClick={() => void onAssign()}
              className="btn-primary"
            >
              Zapisz
            </button>
          </div>
        </section>
      ) : null}

      <section>
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="section-title">Wiadomości</h2>
            <p className="mt-1 text-sm text-ink-muted">
              Rozmowa ze studiem i automatyczne statusy zgłoszenia.
            </p>
          </div>
          <p className="text-xs text-ink-faint">
            {messages.length === 0
              ? 'Pusty wątek'
              : `${messages.length} ${messages.length === 1 ? 'wpis' : 'wpisów'}`}
          </p>
        </div>

        <div className="chat-panel">
          <div ref={chatThreadRef} className="chat-thread">
            {messages.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center py-10 text-center">
                <p className="font-display text-xl tracking-tight text-ink">Brak wiadomości</p>
                <p className="mt-1 max-w-xs text-sm text-ink-muted">
                  Napisz pierwszą wiadomość do artysty albo poczekaj na wycenę ze studia.
                </p>
              </div>
            ) : (
              messages.map((m, index) => {
                const name =
                  [m.author.firstName, m.author.lastName].filter(Boolean).join(' ') ||
                  m.author.email;
                const mine = Boolean(user && m.author.id === user.id && !m.system);
                const time = formatChatTime(m.createdAt);

                if (m.system) {
                  const lines = systemEventLines(m.body);
                  const nextIsSystem = messages[index + 1]?.system;
                  return (
                    <div key={m.id} className="flex flex-col gap-2.5">
                      {lines.map((line, lineIndex) => (
                        <div key={`${m.id}-${lineIndex}`} className="chat-event">
                          <div className="chat-event-rail" aria-hidden>
                            <span className="chat-event-dot" />
                            {lineIndex < lines.length - 1 || nextIsSystem ? (
                              <span className="chat-event-line" />
                            ) : null}
                          </div>
                          <div className="chat-event-body">
                            <p className="text-sm leading-relaxed text-ink">{line}</p>
                            <p className="mt-1.5 text-[11px] text-ink-faint">{time}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  );
                }

                return (
                  <div
                    key={m.id}
                    className={`flex max-w-[min(100%,24rem)] gap-2.5 ${
                      mine ? 'ml-auto flex-row-reverse' : 'mr-auto'
                    }`}
                  >
                    <span
                      className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-medium ${
                        mine
                          ? 'bg-ink text-white'
                          : 'border border-paper-line bg-paper-pure text-ink-muted'
                      }`}
                      aria-hidden
                    >
                      {mine
                        ? 'Ty'
                        : authorInitials(m.author.firstName, m.author.lastName, m.author.email)}
                    </span>
                    <div className={`chat-bubble ${mine ? 'chat-bubble-me' : 'chat-bubble-them'}`}>
                      <p className={`text-[11px] ${mine ? 'text-white/65' : 'text-ink-faint'}`}>
                        {mine ? 'Ty' : name}
                        <span className="mx-1 opacity-50">·</span>
                        {time}
                      </p>
                      {m.body.trim() ? (
                        <p className="mt-1 whitespace-pre-wrap">{m.body}</p>
                      ) : null}
                      {m.attachments && m.attachments.length > 0 ? (
                        <div
                          className={`mt-2 grid gap-2 ${
                            m.attachments.length > 1 ? 'grid-cols-2' : 'grid-cols-1'
                          }`}
                        >
                          {m.attachments.map((a) =>
                            a.url ? (
                              <a
                                key={a.id}
                                href={a.url}
                                target="_blank"
                                rel="noreferrer"
                                className="block overflow-hidden rounded-[0.35rem] no-underline"
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={a.url}
                                  alt={a.fileName}
                                  className="max-h-56 w-full object-cover"
                                />
                              </a>
                            ) : (
                              <p key={a.id} className="text-xs opacity-70">
                                {a.fileName}
                              </p>
                            ),
                          )}
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {item.canMessage ? (
            <form onSubmit={onSendMessage} className="chat-composer">
              {messagePreviews.length > 0 ? (
                <ul className="mb-3 flex flex-wrap gap-2">
                  {messagePreviews.map((src, index) => (
                    <li key={src} className="relative h-16 w-16 overflow-hidden rounded-soft border border-paper-line">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={src} alt="" className="h-full w-full object-cover" />
                      <button
                        type="button"
                        className="absolute right-0.5 top-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-ink text-[10px] text-white"
                        aria-label="Usuń zdjęcie"
                        onClick={() => removeMessageFile(index)}
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <label className="field min-w-0 flex-1">
                  <span className="sr-only">Wiadomość</span>
                  <textarea
                    rows={2}
                    value={messageBody}
                    onChange={(e) => setMessageBody(e.target.value)}
                    placeholder="Napisz wiadomość albo dołącz projekt…"
                    className="field-input !min-h-[2.75rem] resize-y"
                  />
                </label>
                <div className="flex shrink-0 gap-2">
                  <input
                    ref={messageFileInputRef}
                    type="file"
                    accept={MESSAGE_ATTACHMENT.allowedMimeTypes.join(',')}
                    multiple
                    className="hidden"
                    onChange={(e) => onPickMessageFiles(e.target.files)}
                  />
                  <button
                    type="button"
                    className="btn-ghost"
                    disabled={pending || messageFiles.length >= MESSAGE_ATTACHMENT.maxFiles}
                    onClick={() => messageFileInputRef.current?.click()}
                  >
                    Zdjęcie
                  </button>
                  <button
                    type="submit"
                    disabled={pending || (!messageBody.trim() && messageFiles.length === 0)}
                    className="btn-primary"
                  >
                    {pending ? 'Wysyłam…' : 'Wyślij'}
                  </button>
                </div>
              </div>
              <p className="mt-2 text-[11px] text-ink-faint">
                JPEG / PNG / WebP · max {MESSAGE_ATTACHMENT.maxFiles} plików ·{' '}
                {Math.round(MESSAGE_ATTACHMENT.maxBytes / (1024 * 1024))} MB każdy
              </p>
            </form>
          ) : (
            <p className="border-t border-paper-line px-4 py-3 text-xs text-ink-faint sm:px-5">
              Wątek jest tylko do odczytu w tym statusie zgłoszenia.
            </p>
          )}
        </div>
      </section>

      {(item.isArchived && user?.role === 'ADMIN') ||
      (!item.isArchived && item.canArchive) ? (
        <section className="section-card mb-8">
          <h2 className="section-title">Zarządzanie zgłoszeniem</h2>
          <p className="mt-2 text-sm text-ink-muted">
            {item.isArchived
              ? 'Z archiwum możesz przywrócić zgłoszenie albo usunąć je trwale.'
              : 'Usunięcie przenosi zgłoszenie do archiwum. Stamtąd dopiero da się skasować je na zawsze.'}
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            {item.isArchived && user?.role === 'ADMIN' ? (
              <button
                type="button"
                disabled={pending}
                onClick={() => void onRestore()}
                className="btn-ghost"
              >
                Przywróć z archiwum
              </button>
            ) : null}
            {!item.isArchived && item.canArchive ? (
              <button
                type="button"
                disabled={pending}
                onClick={() => void onRemove('archive')}
                className="btn-danger"
              >
                Usuń (do archiwum)
              </button>
            ) : null}
            {item.isArchived && item.canHardDelete ? (
              <button
                type="button"
                disabled={pending}
                onClick={() => void onRemove('hard')}
                className="btn-danger"
              >
                Usuń na zawsze
              </button>
            ) : null}
          </div>
        </section>
      ) : null}
      </div>
    </main>
  );
}
