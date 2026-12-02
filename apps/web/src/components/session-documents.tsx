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
  /** Miękki gate: podkreślenie po potwierdzeniu */
  highlight?: boolean;
  editable?: boolean;
  onChanged: () => Promise<void> | void;
};

export function SessionDocumentsPanel({
  sessionId,
  documents,
  role,
  highlight = false,
  editable = true,
  onChanged,
}: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const isClient = role === 'CLIENT' || role === 'ADMIN';
  const isStaff = role === 'ARTIST' || role === 'ADMIN';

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
      if (!res.ok) {
        throw new Error('Nie udało się pobrać wzoru');
      }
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

  const missing = documents.filter((d) => d.status === 'MISSING').length;

  return (
    <div
      className={
        highlight
          ? 'mt-4 rounded-soft border border-paper-line bg-paper-soft/40 px-4 py-3'
          : 'mt-3'
      }
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-medium text-ink">Dokumenty przed sesją</p>
        {highlight && missing > 0 ? (
          <p className="text-xs text-ink-muted">
            Brakuje {missing} — możesz też donieść podpisane na miejscu
          </p>
        ) : null}
        {highlight && missing === 0 ? (
          <p className="text-xs text-ink-muted">Komplet (online lub na miejscu)</p>
        ) : null}
      </div>

      {error ? (
        <p className="alert mt-2 text-xs" role="alert">
          {error}
        </p>
      ) : null}

      <ul className="mt-3 space-y-3">
        {documents.map((doc) => {
          const label = SESSION_DOCUMENT_TYPE_LABELS[doc.type];
          const statusLabel = SESSION_DOCUMENT_STATUS_LABELS[doc.status];
          const keyUp = `up-${doc.type}`;
          const keyOn = `on-${doc.type}`;
          const keyRecv = `recv-${doc.type}`;
          const keyClr = `clr-${doc.type}`;

          return (
            <li key={doc.id} className="border-t border-paper-line pt-3 first:border-t-0 first:pt-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-ink">{label}</span>
                <span className="status-pill text-[10px]">{statusLabel}</span>
                {doc.templateVersion ? (
                  <span className="text-[10px] text-ink-faint">{doc.templateVersion}</span>
                ) : null}
              </div>
              {doc.uploadedAt ? (
                <p className="mt-1 text-[11px] text-ink-faint">
                  Przesłano {new Date(doc.uploadedAt).toLocaleString('pl-PL')}
                  {doc.fileName ? ` · ${doc.fileName}` : ''}
                </p>
              ) : null}
              {doc.receivedAt ? (
                <p className="mt-1 text-[11px] text-ink-faint">
                  Odebrano {new Date(doc.receivedAt).toLocaleString('pl-PL')}
                </p>
              ) : null}

              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn-text text-xs"
                  disabled={busy === `tpl-${doc.type}`}
                  onClick={() => void downloadTemplate(doc.type)}
                >
                  Pobierz wzór
                </button>

                {doc.url ? (
                  <a
                    href={doc.url}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-text text-xs no-underline"
                  >
                    Otwórz plik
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
                    <button
                      type="button"
                      className="btn-primary btn-sm"
                      disabled={busy === keyUp}
                      onClick={() => inputRefs.current[doc.type]?.click()}
                    >
                      {busy === keyUp ? 'Wysyłam…' : 'Wgraj podpisany'}
                    </button>
                    {doc.status !== 'ON_SITE' && doc.status !== 'RECEIVED_ON_SITE' ? (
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
                        Przyniosę na miejscu
                      </button>
                    ) : null}
                    {doc.status !== 'MISSING' ? (
                      <button
                        type="button"
                        className="btn-danger text-xs"
                        disabled={busy === keyClr}
                        onClick={() =>
                          void run(keyClr, async () => {
                            await apiFetch(`/sessions/${sessionId}/documents/${doc.type}`, {
                              method: 'DELETE',
                              accessToken: getAccessToken()!,
                            });
                          })
                        }
                      >
                        Wyczyść
                      </button>
                    ) : null}
                  </>
                ) : null}

                {editable &&
                isStaff &&
                (doc.status === 'ON_SITE' || doc.status === 'RECEIVED_ON_SITE') ? (
                  <button
                    type="button"
                    className="btn-text text-xs"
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
                    {doc.status === 'RECEIVED_ON_SITE' ? 'Odebrane' : 'Oznacz odebrane'}
                  </button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
