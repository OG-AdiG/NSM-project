import Image from 'next/image';
import Link from 'next/link';
import { ReactNode } from 'react';

type Props = {
  eyebrow: string;
  title: string;
  description: string;
  backHref?: string;
  backLabel?: string;
  actions?: ReactNode;
};

export function PageHero({
  eyebrow,
  title,
  description,
  backHref,
  backLabel = '← Wróć',
  actions,
}: Props) {
  return (
    <section className="page-hero relative isolate overflow-hidden text-white">
      <Image
        src="/hero-home.jpg"
        alt=""
        fill
        priority
        sizes="100vw"
        className="object-cover object-[center_30%] page-hero-image"
      />
      <div className="page-hero-veil absolute inset-0" aria-hidden />

      <div className="relative mx-auto flex min-h-[min(48vh,24rem)] max-w-5xl flex-col justify-end px-4 pb-8 pt-14 sm:min-h-[22rem] sm:px-8 sm:pb-12 sm:pt-16">
        {backHref ? (
          <Link
            href={backHref}
            className="hero-enter mb-4 self-start text-sm font-medium text-white no-underline drop-shadow transition hover:text-white/90 sm:mb-5"
          >
            {backLabel}
          </Link>
        ) : null}
        <p className="hero-enter hero-eyebrow">
          {eyebrow}
        </p>
        <h1 className="font-display hero-enter mt-2 text-[clamp(2.15rem,9vw,4.75rem)] leading-[0.94] tracking-tight text-white sm:mt-3">
          {title}
        </h1>
        <p className="hero-enter mt-3 max-w-lg text-[0.95rem] leading-relaxed text-white sm:mt-4 sm:text-[1.05rem]">
          {description}
        </p>
        {actions ? (
          <div className="hero-enter hero-actions mt-5 flex w-full flex-col gap-2 sm:mt-7 sm:w-auto sm:flex-row sm:flex-wrap sm:gap-3">
            {actions}
          </div>
        ) : null}
      </div>
    </section>
  );
}
