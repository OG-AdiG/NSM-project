'use client';

import { useRouter } from 'next/navigation';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { DEFAULT_PRICING_PARAMS, PricingParams } from '@nsm/shared';
import { PageHero } from '@/components/page-hero';
import { apiFetch, ApiError } from '@/lib/api';
import { getAccessToken, getStoredUser } from '@/lib/auth-storage';

type FormState = PricingParams & { styleText: string };

function toForm(p: PricingParams): FormState {
  return {
    ...p,
    styleText: Object.entries(p.styleMultipliers)
      .map(([k, v]) => `${k}=${v}`)
      .join('\n'),
  };
}

function parseStyles(text: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const line of text.split(/\n|,/)) {
    const m = line.trim().match(/^([^=:\s]+)\s*[=:]\s*([\d.]+)$/);
    if (!m) continue;
    const n = Number(m[2]);
    if (Number.isFinite(n) && n > 0) out[m[1].toLowerCase()] = n;
  }
  return out;
}

export default function AdminPricingPage() {
  const router = useRouter();
  const [form, setForm] = useState<FormState>(() => toForm(DEFAULT_PRICING_PARAMS));
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);

  const load = useCallback(async () => {
    const token = getAccessToken();
    if (!token) return;
    const s = await apiFetch<PricingParams & { updatedAt?: string }>('/admin/pricing', {
      accessToken: token,
    });
    setForm(
      toForm({
        ...DEFAULT_PRICING_PARAMS,
        ...s,
        styleMultipliers: {
          ...DEFAULT_PRICING_PARAMS.styleMultipliers,
          ...(s.styleMultipliers ?? {}),
        },
      }),
    );
  }, []);

  useEffect(() => {
    const token = getAccessToken();
    const user = getStoredUser();
    if (!token || user?.role !== 'ADMIN') {
      router.replace(token ? '/zgloszenia' : '/logowanie');
      return;
    }
    setReady(true);
    load().catch((err: Error) => setError(err.message));
  }, [load, router]);

  function num(key: keyof PricingParams, value: string) {
    const n = Number(value);
    if (!Number.isFinite(n)) return;
    setForm((f) => ({ ...f, [key]: n }));
  }

  async function onSave(e: FormEvent) {
    e.preventDefault();
    const token = getAccessToken();
    if (!token) return;
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const styleMultipliers = parseStyles(form.styleText);
      await apiFetch('/admin/pricing', {
        method: 'PUT',
        accessToken: token,
        body: JSON.stringify({
          sizeBaseSmall: form.sizeBaseSmall,
          sizeBaseMedium: form.sizeBaseMedium,
          sizeBaseLarge: form.sizeBaseLarge,
          sizeBaseSleeve: form.sizeBaseSleeve,
          sizeBaseDefault: form.sizeBaseDefault,
          colorMult: form.colorMult,
          partHardMult: form.partHardMult,
          partLargeMult: form.partLargeMult,
          sessionsHighPln: form.sessionsHighPln,
          sessionsMidPln: form.sessionsMidPln,
          styleMultipliers:
            Object.keys(styleMultipliers).length > 0
              ? styleMultipliers
              : form.styleMultipliers,
        }),
      });
      setOk('Zapisano parametry kalkulatora.');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Zapis nieudany');
    } finally {
      setBusy(false);
    }
  }

  if (!ready) {
    return (
      <main className="page-wide">
        <p className="lede">Ładowanie…</p>
      </main>
    );
  }

  return (
    <main>
      <PageHero
        eyebrow="Admin"
        title="Parametry kalkulatora"
        description="Bazy cenowe według rozmiaru, mnożniki stylu/koloru/miejsca oraz progi liczby sesji."
        backHref="/admin"
        backLabel="← Panel admina"
      />
      <div className="page-wide !pt-10">
        {error ? (
          <p className="alert mb-4" role="alert">
            {error}
          </p>
        ) : null}
        {ok ? (
          <p className="alert mb-4" role="status">
            {ok}
          </p>
        ) : null}

        <form onSubmit={(e) => void onSave(e)} className="grid max-w-3xl gap-4 sm:grid-cols-2">
          {(
            [
              ['sizeBaseSmall', 'Baza: mały'],
              ['sizeBaseMedium', 'Baza: średni'],
              ['sizeBaseLarge', 'Baza: duży'],
              ['sizeBaseSleeve', 'Baza: rękaw'],
              ['sizeBaseDefault', 'Baza: domyślna'],
              ['colorMult', 'Mnożnik koloru'],
              ['partHardMult', 'Mnożnik miejsca trudnego'],
              ['partLargeMult', 'Mnożnik większej okolicy'],
              ['sessionsHighPln', 'Próg 3 sesji (max zł)'],
              ['sessionsMidPln', 'Próg 2 sesji (max zł)'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex flex-col gap-1 text-sm">
              <span className="font-medium">{label}</span>
              <input
                type="number"
                step="any"
                required
                value={form[key]}
                onChange={(e) => num(key, e.target.value)}
                className="field-input"
              />
            </label>
          ))}

          <label className="flex flex-col gap-1 text-sm sm:col-span-2">
            <span className="font-medium">Mnożniki stylów (jeden w linii: styl=1.25)</span>
            <textarea
              rows={8}
              value={form.styleText}
              onChange={(e) => setForm((f) => ({ ...f, styleText: e.target.value }))}
              className="field-input font-mono text-xs"
            />
          </label>

          <button type="submit" disabled={busy} className="btn-primary self-start sm:col-span-2">
            {busy ? 'Zapisuję…' : 'Zapisz'}
          </button>
        </form>
      </div>
    </main>
  );
}
