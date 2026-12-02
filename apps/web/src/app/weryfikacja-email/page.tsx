'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { AuthMessage, AuthShell } from '@/components/auth-form';
import { apiFetch } from '@/lib/api';

function VerifyInner() {
  const params = useSearchParams();
  const token = params.get('token');
  const [status, setStatus] = useState<'loading' | 'ok' | 'error'>('loading');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!token) {
      setStatus('error');
      setMessage('Brak tokenu weryfikacyjnego w odnośniku.');
      return;
    }
    apiFetch<{ message: string }>('/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ token }),
    })
      .then((r) => {
        setStatus('ok');
        setMessage(r.message);
      })
      .catch((err: Error) => {
        setStatus('error');
        setMessage(err.message);
      });
  }, [token]);

  if (status === 'loading') {
    return (
      <AuthShell>
        <p className="eyebrow">NSM Ink</p>
        <h1 className="font-display mt-2 text-3xl tracking-tight text-ink">Weryfikacja e-mail</h1>
        <p className="mt-3 text-sm text-ink-muted">Potwierdzanie…</p>
      </AuthShell>
    );
  }

  return (
    <AuthMessage
      title={status === 'ok' ? 'E-mail potwierdzony' : 'Weryfikacja nieudana'}
      action={
        <Link href="/logowanie" className="btn-primary no-underline">
          Przejdź do logowania
        </Link>
      }
    >
      {message}
    </AuthMessage>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <AuthShell>
          <p className="lede">Ładowanie…</p>
        </AuthShell>
      }
    >
      <VerifyInner />
    </Suspense>
  );
}
