'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { AuthForm, AuthMessage, AuthShell, Field } from '@/components/auth-form';
import { apiFetch } from '@/lib/api';

function ResetInner() {
  const params = useSearchParams();
  const token = params.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const [message, setMessage] = useState('');

  if (!token) {
    return (
      <AuthMessage
        title="Link niekompletny"
        action={
          <Link href="/przypomnij-haslo" className="btn-primary no-underline">
            Poproś o nowy link
          </Link>
        }
      >
        Brak tokenu resetu w odnośniku.
      </AuthMessage>
    );
  }

  if (done) {
    return (
      <AuthMessage
        title="Hasło zmienione"
        action={
          <Link href="/logowanie" className="btn-primary no-underline">
            Zaloguj się
          </Link>
        }
      >
        {message}
      </AuthMessage>
    );
  }

  return (
    <AuthForm
      title="Nowe hasło"
      subtitle="Ustaw nowe hasło do konta NSM Ink."
      submitLabel="Zapisz hasło"
      onSubmit={async () => {
        const res = await apiFetch<{ message: string }>('/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ token, password }),
        });
        setMessage(res.message);
        setDone(true);
      }}
    >
      <Field
        label="Nowe hasło (min. 8 znaków, litera i cyfra)"
        id="password"
        type="password"
        value={password}
        onChange={setPassword}
        autoComplete="new-password"
        required
      />
    </AuthForm>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <AuthShell>
          <p className="lede">Ładowanie…</p>
        </AuthShell>
      }
    >
      <ResetInner />
    </Suspense>
  );
}
