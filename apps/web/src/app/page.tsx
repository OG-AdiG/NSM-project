import Image from 'next/image';
import Link from 'next/link';
import { HomeHeroCtas } from '@/components/home-hero-ctas';

export default function HomePage() {
  return (
    <main>
      <section className="relative isolate min-h-[calc(100vh-3.5rem)] overflow-hidden">
        <Image
          src="/hero-home.jpg"
          alt=""
          fill
          priority
          sizes="100vw"
          className="object-cover object-[center_38%] hero-image"
        />
        <div className="hero-veil-moon absolute inset-0" aria-hidden />

        <div className="relative mx-auto flex min-h-[calc(100vh-3.5rem)] max-w-5xl flex-col justify-end px-5 pb-12 pt-20 sm:px-8 sm:pb-24">
          <div className="max-w-lg">
            <p className="hero-enter hero-eyebrow">Studio tatuażu</p>
            <p className="hero-enter hero-copy mt-3 font-display text-[clamp(2.6rem,10vw,4.5rem)] leading-[0.92] tracking-tight">
              NSM Ink
            </p>
            <h1 className="sr-only">NSM Ink</h1>
            <p className="hero-enter hero-copy mt-4 max-w-md text-[1.05rem] leading-[1.65] text-white sm:mt-5 sm:text-xl sm:leading-relaxed">
              Zgłoszenia, wyceny i terminy — spokojnie, w jednym miejscu.
            </p>
            <HomeHeroCtas />
          </div>
        </div>
      </section>

      <section className="home-band">
        <div className="mx-auto max-w-5xl px-5 py-16 sm:px-8 sm:py-24">
          <div className="max-w-xl">
            <p className="eyebrow">Proces</p>
            <h2 className="font-display mt-3 text-3xl tracking-tight text-ink sm:text-4xl">
              Od pomysłu do sesji
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-ink-muted sm:text-[0.95rem]">
              Prosty przebieg bez chaosu w wiadomościach — wszystko zostaje w jednym panelu.
            </p>
          </div>

          <ol className="mt-12 grid gap-4 sm:grid-cols-3 sm:gap-5">
            {[
              {
                n: '01',
                title: 'Zgłoszenie',
                body: 'Opisz motyw, dołącz referencje i wybierz preferowany termin.',
              },
              {
                n: '02',
                title: 'Wycena',
                body: 'Artysta ocenia projekt i proponuje cenę oraz czas sesji.',
              },
              {
                n: '03',
                title: 'Termin',
                body: 'Po akceptacji rezerwujesz slot w grafiku studia i opłacasz zadatek.',
              },
            ].map((step) => (
              <li key={step.n} className="section-card">
                <p className="font-display text-2xl tracking-wide text-ink/30">{step.n}</p>
                <h3 className="mt-4 text-sm font-medium tracking-wide text-ink">{step.title}</h3>
                <p className="mt-2.5 text-sm leading-relaxed text-ink-muted">{step.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="home-band-ink">
        <div className="mx-auto flex max-w-5xl flex-col gap-6 px-5 py-14 sm:flex-row sm:items-end sm:justify-between sm:px-8 sm:py-20">
          <div className="max-w-lg">
            <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-white/55">
              Gotowy?
            </p>
            <h2 className="font-display mt-3 text-3xl tracking-tight text-white sm:text-4xl">
              Zacznij od zgłoszenia
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-white/65">
              Opisz projekt — studio wróci z wyceną i propozycją terminu.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:gap-3">
            <Link href="/zgloszenie" className="btn-on-dark no-underline">
              Nowe zgłoszenie
            </Link>
            <Link href="/zgloszenia" className="btn-ghost-on-dark no-underline">
              Przejdź do panelu
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
