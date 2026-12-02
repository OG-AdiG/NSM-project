'use client';

import {
  SESSION_DOCUMENT_FILE,
  SESSION_DOCUMENT_STATUS_LABELS,
  SESSION_DOCUMENT_TYPE_LABELS,
  SessionDocumentStatus,
  SessionDocumentType,
} from '@nsm/shared';
import { useRef, useState } from 'react';
import { ApiError, apiFetch } from '@/lib/api';
import { getAccessToken } from '@/lib/auth-storage';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

export type SessionDocumentDto = {
  id: string;
  sessionId: string;
  type: SessionDocumentType;
  status: SessionDocumentStatus;
  templateVersion: string | null;
  fileName: string | null;
  uploadedAt: string | null;
  receivedAt: string | null;
  url: string | null;
  templateUrl: string;
};

type Props = {
  sessionId: string;
  documents: SessionDocumentDto[];
  role: string | null;
  highlight?: boolean;
  editable?: boolean;
  /** Domyślnie otwarte, gdy coś jeszcze brakuje. */
  defaultOpen?: boolean;
  /** Dokumenty raz na projekt wielosesyjny */
  scope?: 'project' | 'session';
  onChanged: () => Promise<void> | void;
};

function isDone(status: SessionDocumentStatus) {
  return status === 'APPROVED' || status === 'RECEIVED_ON_SITE';
}

function needsClientAction(status: SessionDocumentStatus) {
  return status === 'MISSING' || status === 'REJECTED';
}

function friendlyStatus(status: SessionDocumentStatus) {
  switch (status) {
    case 'MISSING':
      return 'Do uzupełnienia';
    case 'UPLOADED':
      return 'Oczekuje na akceptację artysty';
    case 'APPROVED':
      return 'Zaakceptowane przez artystę';
    case 'REJECTED':
      return 'Odrzucone — wgraj ponownie';
    case 'ON_SITE':
      return 'Podpiszesz w studiu';
    case 'RECEIVED_ON_SITE':
      return 'Odebrane w studiu';
    default:
      return SESSION_DOCUMENT_STATUS_LABELS[status];
  }
}

function DocMark({ done }: { done: boolean }) {
  return (
    <span
      className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px] ${
        done
          ? 'border-ink bg-ink text-white'
          : 'border-paper-line bg-paper-pure text-ink-faint'
      }`}
      aria-hidden
    >
      {done ? (
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path
            d="M2.5 6.2 4.8 8.5 9.5 3.5"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ) : (
        <span className="h-1.5 w-1.5 rounded-full bg-current opacity-40" />
      )}
    </span>
  );
}

export function SessionDocumentsPanel({
  sessionId,
  documents,
  role,
  highlight = false,
  editable = true,
  defaultOpen,
  scope = 'session',
  onChanged,
}: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const isClient = role === 'CLIENT' || role === 'ADMIN';
  const isStaff = role === 'ARTIST' || role === 'ADMIN';
  const pending = documents.filter((d) => !isDone(d.status)).length;
  const complete = pending === 0 && documents.length > 0;
  const doneCount = documents.length - pending;
  const progress = documents.length
    ? Math.round((doneCount / documents.length) * 100)
    : 0;
  const [open, setOpen] = useState(() => defaultOpen ?? !complete);

  async function run(key: string, fn: () => Promise<void>) {
    const token = getAccessToken();
    if (!token) return;
    setBusy(key);
    setError(null);
    try {
      await fn();
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Operacja nieudana');
    } finally {
      setBusy(null);
    }
  }

  async function downloadTemplate(type: SessionDocumentType) {
    const token = getAccessToken();
    if (!token) return;
    setBusy(`tpl-${type}`);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/documents/templates/${type}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Nie udało się pobrać wzoru');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${type.toLowerCase()}-wzor.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać wzoru');
    } finally {
      setBusy(null);
    }
  }

  async function onUpload(type: SessionDocumentType, file: File | undefined) {
    if (!file) return;
    if (!(SESSION_DOCUMENT_FILE.allowedMimeTypes as readonly string[]).includes(file.type)) {
      setError('Dozwolone pliki: PDF, JPEG, PNG');
      return;
    }
    if (file.size > SESSION_DOCUMENT_FILE.maxBytes) {
      setError(
        `Plik jest za duży (max ${Math.round(SESSION_DOCUMENT_FILE.maxBytes / (1024 * 1024))} MB)`,
      );
      return;
    }
    await run(`up-${type}`, async () => {
      const token = getAccessToken()!;
      const form = new FormData();
      form.append('file', file);
      await apiFetch(`/sessions/${sessionId}/documents/${type}/upload`, {
        method: 'POST',
        accessToken: token,
        body: form,
      });
    });
  }

  return (
    <div>
      <button
        type="button"
        className="-mx-1 flex w-[calc(100%+0.5rem)] items-center gap-3 rounded-soft px-1 py-1 text-left transition-colors hover:bg-paper-pure/70"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="font-display text-xl tracking-tight text-ink">
              {scope === 'project' ? 'Dokumenty projektu' : 'Dokumenty przed sesją'}
            </span>
            <span className="text-xs text-ink-faint">
              {complete
                ? 'Uzupełnione'
                : pending === 1
                  ? '1 do uzupełnienia'
                  : `${pending} do uzupełnienia`}
            </span>
          </span>
          {scope === 'project' ? (
            <span className="mt-1 block text-xs text-ink-muted">
              Jedna zgoda i ankieta na cały projekt — obowiązują wszystkie sesje.
            </span>
          ) : null}
        </span>
        <span className="hidden min-w-[6.5rem] sm:block">
          <span className="block text-right text-xs text-ink-faint">
            {doneCount}/{documents.length} gotowe
          </span>
          <span className="mt-2 block h-1 overflow-hidden rounded-full bg-paper-line">
            <span
              className="block h-full rounded-full bg-ink transition-[width] duration-300"
              style={{ width: `${progress}%` }}
            />
          </span>
        </span>
        <span
          className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-paper-line bg-paper-pure text-ink transition-transform duration-200 ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path
              d="M3.5 5.25 7 8.75l3.5-3.5"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      </button>

      {open ? (
        <div className="mt-4">
          <p className="max-w-md text-sm leading-relaxed text-ink-muted">
            {complete
              ? scope === 'project'
                ? 'Wszystko uzupełnione dla całego projektu.'
                : 'Wszystko uzupełnione — online albo podpis w studiu.'
              : scope === 'project'
                ? 'Uzupełnij raz — dokumenty dotyczą wszystkich sesji tego zgłoszenia.'
                : highlight
                  ? 'Uzupełnij dokumenty albo zaznacz podpis w studiu.'
                  : 'Zgoda i ankieta — niezależnie od terminu i zadatku.'}
          </p>

          {error ? (
            <p className="alert mt-4 text-sm" role="alert">
              {error}
            </p>
          ) : null}

          <ol className="mt-5 divide-y divide-paper-line border-y border-paper-line">
            {documents.map((doc, index) => {
              const done = isDone(doc.status);
              const keyUp = `up-${doc.type}`;
              const keyOn = `on-${doc.type}`;
              const keyRecv = `recv-${doc.type}`;
              const keyAppr = `appr-${doc.type}`;
              const keyRej = `rej-${doc.type}`;
              const keyClr = `clr-${doc.type}`;
              const clientCanUpload =
                needsClientAction(doc.status) || doc.status === 'UPLOADED';
              const clientCanOnSite =
                needsClientAction(doc.status) || doc.status === 'UPLOADED';

              return (
                <li key={doc.id} className="flex gap-3 py-4 sm:gap-4">
                  <DocMark done={done} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                      <div>
                        <p className="text-sm font-medium text-ink">
                          <span className="mr-2 text-ink-faint">
                            {String(index + 1).padStart(2, '0')}
                          </span>
                          {SESSION_DOCUMENT_TYPE_LABELS[doc.type]}
                        </p>
                        <p
                          className={`mt-1 text-xs ${
                            doc.status === 'REJECTED'
                              ? 'text-red-700'
                              : doc.status === 'UPLOADED'
                                ? 'text-amber-800'
                                : 'text-ink-muted'
                          }`}
                        >
                          {friendlyStatus(doc.status)}
                        </p>
                      </div>
                      {doc.fileName ? (
                        <p className="max-w-[14rem] truncate text-xs text-ink-faint">
                          {doc.fileName}
                        </p>
                      ) : null}
                    </div>

                    {(doc.uploadedAt || doc.receivedAt) && (
                      <p className="mt-1.5 text-[11px] text-ink-faint">
                        {doc.uploadedAt
                          ? `Przesłano ${new Date(doc.uploadedAt).toLocaleString('pl-PL')}`
                          : null}
                        {doc.receivedAt
                          ? `${doc.uploadedAt ? ' · ' : ''}${
                              doc.status === 'APPROVED'
                                ? 'Zaakceptowano'
                                : doc.status === 'REJECTED'
                                  ? 'Odrzucono'
                                  : 'Odebrano'
                            } ${new Date(doc.receivedAt).toLocaleString('pl-PL')}`
                          : null}
                      </p>
                    )}

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        className="btn-ghost btn-sm"
                        disabled={busy === `tpl-${doc.type}`}
                        onClick={() => void downloadTemplate(doc.type)}
                      >
                        {busy === `tpl-${doc.type}` ? 'Pobieram…' : 'Pobierz wzór PDF'}
                      </button>

                      {doc.url ? (
                        <a
                          href={doc.url}
                          target="_blank"
                          rel="noreferrer"
                          className="btn-ghost btn-sm no-underline"
                        >
                          Zobacz plik
                        </a>
                      ) : null}

                      {editable && isClient ? (
                        <>
                          <input
                            ref={(el) => {
                              inputRefs.current[doc.type] = el;
                            }}
                            type="file"
                            accept=".pdf,image/jpeg,image/png,application/pdf"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              e.target.value = '';
                              void onUpload(doc.type, f);
                            }}
                          />
                          {clientCanUpload ? (
                            <button
                              type="button"
                              className="btn-primary btn-sm"
                              disabled={busy === keyUp}
                              onClick={() => inputRefs.current[doc.type]?.click()}
                            >
                              {busy === keyUp
                                ? 'Wysyłam…'
                                : doc.status === 'REJECTED'
                                  ? 'Wgraj ponownie'
                                  : 'Wgraj podpisany'}
                            </button>
                          ) : null}
                          {clientCanOnSite ? (
                            <button
                              type="button"
                              className="btn-text text-xs"
                              disabled={busy === keyOn}
                              onClick={() =>
                                void run(keyOn, async () => {
                                  await apiFetch(
                                    `/sessions/${sessionId}/documents/${doc.type}/on-site`,
                                    { method: 'POST', accessToken: getAccessToken()! },
                                  );
                                })
                              }
                            >
                              Podpiszę w studiu
                            </button>
                          ) : null}
                          {doc.status !== 'MISSING' ? (
                            <button
                              type="button"
                              className="btn-danger text-xs"
                              disabled={busy === keyClr}
                              onClick={() =>
                                void run(keyClr, async () => {
                                  await apiFetch(
                                    `/sessions/${sessionId}/documents/${doc.type}`,
                                    {
                                      method: 'DELETE',
                                      accessToken: getAccessToken()!,
                                    },
                                  );
                                })
                              }
                            >
                              Resetuj
                            </button>
                          ) : null}
                        </>
                      ) : null}

                      {editable && isStaff && doc.status === 'UPLOADED' ? (
                        <>
                          <button
                            type="button"
                            className="btn-primary btn-sm"
                            disabled={busy === keyAppr || busy === keyRej}
                            onClick={() =>
                              void run(keyAppr, async () => {
                                await apiFetch(
                                  `/sessions/${sessionId}/documents/${doc.type}/approve`,
                                  { method: 'POST', accessToken: getAccessToken()! },
                                );
                              })
                            }
                          >
                            {busy === keyAppr ? 'Zapisuję…' : 'Potwierdź'}
                          </button>
                          <button
                            type="button"
                            className="btn-danger btn-sm"
                            disabled={busy === keyAppr || busy === keyRej}
                            onClick={() => {
                              const reason = window.prompt(
                                'Powód odrzucenia (opcjonalnie):',
                              );
                              if (reason === null) return;
                              void run(keyRej, async () => {
                                await apiFetch(
                                  `/sessions/${sessionId}/documents/${doc.type}/reject`,
                                  {
                                    method: 'POST',
                                    accessToken: getAccessToken()!,
                                    body: JSON.stringify({ reason: reason.trim() || undefined }),
                                  },
                                );
                              });
                            }}
                          >
                            {busy === keyRej ? 'Zapisuję…' : 'Odrzuć'}
                          </button>
                        </>
                      ) : null}

                      {editable &&
                      isStaff &&
                      (doc.status === 'ON_SITE' || doc.status === 'RECEIVED_ON_SITE') ? (
                        <button
                          type="button"
                          className="btn-primary btn-sm"
                          disabled={busy === keyRecv || doc.status === 'RECEIVED_ON_SITE'}
                          onClick={() =>
                            void run(keyRecv, async () => {
                              await apiFetch(
                                `/sessions/${sessionId}/documents/${doc.type}/receive`,
                                { method: 'POST', accessToken: getAccessToken()! },
                              );
                            })
                          }
                        >
                          {doc.status === 'RECEIVED_ON_SITE'
                            ? 'Odebrane'
                            : busy === keyRecv
                              ? 'Zapisuję…'
                              : 'Oznacz odebrane'}
                        </button>
                      ) : null}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      ) : null}
    </div>
  );
}
