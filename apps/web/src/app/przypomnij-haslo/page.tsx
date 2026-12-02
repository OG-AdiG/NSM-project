'use client';

import Link from 'next/link';
import { useState } from 'react';
import { AuthForm, AuthMessage, Field } from '@/components/auth-form';
import { apiFetch } from '@/lib/api';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [done, setDone] = useState(false);
  const [message, setMessage] = useState('');

  if (done) {
    return (
      <AuthMessage
        title="Sprawdź e-mail"
        action={
          <Link href="/logowanie" className="btn-primary no-underline">
            Powrót do logowania
          </Link>
        }
      >
        {message}
      </AuthMessage>
    );
  }

  return (
    <AuthForm
      title="Przypomnij hasło"
      subtitle="Podaj e-mail — wyślemy link do ustawienia nowego hasła."
      submitLabel="Wyślij link"
      onSubmit={async () => {
        const res = await apiFetch<{ message: string }>('/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        setMessage(res.message);
        setDone(true);
      }}
      footer={
        <Link href="/logowanie" className="btn-text">
          Powrót do logowania
        </Link>
      }
    >
      <Field
        label="E-mail"
        id="email"
        type="email"
        value={email}
        onChange={setEmail}
        autoComplete="email"
        required
      />
    </AuthForm>
  );
}
