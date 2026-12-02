# Architektura (szkielet)

Zgodnie z założeniami z rozdziału 1.7 pracy.

```text
                 ┌──────────────────────┐
                 │  apps/web (Next.js)  │  klient + panel admin
                 └──────────┬───────────┘
                            │ HTTPS / REST
                 ┌──────────▼───────────┐
   apps/ios ────►│  apps/api (NestJS)   │◄──── Stripe webhooks
   (SwiftUI)     │  JWT · Swagger       │
                 └────┬─────┬─────┬─────┘
                      │     │     │
              ┌───────▼┐ ┌──▼──┐ ┌▼────────┐
              │Postgres│ │Redis│ │MinIO/S3 │
              │ Prisma │ │BullMQ│ │pliki   │
              └────────┘ └─────┘ └─────────┘
```

## Pakiety w monorepo

| Ścieżka | Rola |
| --- | --- |
| `apps/api` | REST API (NestJS + Prisma + PostgreSQL) |
| `apps/web` | Aplikacja webowa (Next.js + Tailwind) |
| `apps/ios` | Aplikacja właściciela (SwiftUI) – placeholder |
| `packages/shared` | Wspólne typy / stałe |
| `docker/` | Wolumeny lokalne, przyszły Nginx |
| `docs/` | Wymagania, architektura, notatki do pracy |

## Zasady „bez syfu”

1. **Sekrety tylko w `.env`** (skopiuj z `.env.example`). Nigdy w gicie.
2. **Jeden lockfile** (`pnpm-lock.yaml`) w root – instalacja tylko przez `pnpm install` z roota.
3. **Kod domenowy w API**, web tylko UI + wywołania API; iOS też tylko klient API.
4. **Migracje Prisma** w `apps/api/prisma/migrations` – żadnych ręcznych zmian w prod DB.
5. **Pliki użytkowników** w S3/MinIO, nie w repo i nie w `public/` Next.js.
6. **Feature branches + PR**; CI (`/.github/workflows/ci.yml`) musi przejść przed merge.
7. Checklist FR/NFR: `docs/wymagania.md`.

## Porty (dev)

| Usługa | Port |
| --- | --- |
| Next.js | 3000 |
| NestJS API | 3001 |
| Swagger | 3001/api/docs |
| PostgreSQL | 5433 (host → 5432 w kontenerze) |
| Redis | 6379 |
| MinIO API | 9000 |
| MinIO Console | 9001 |
| Mailpit SMTP | 1025 |
| Mailpit UI | 8025 |

## Pliki (MinIO / FR-08)

- Bucket prywatny: `S3_BUCKET` (`nsm-files`) — zdjęcia referencyjne zgłoszeń.
- Upload: `POST /api/submissions/:id/photos` (multipart, pole `file`).
- Usuwanie: `DELETE /api/submissions/:id/photos/:photoId`.
- Podgląd: podpisane URL GET (TTL ~15 min) w odpowiedzi szczegółów zgłoszenia.
- Na serwerze Docker: `docker compose up -d minio` (obraz `bitnamilegacy/minio`).
- `S3_ENDPOINT` musi być osiągalny z przeglądarki (IP LAN, nie `localhost` z Windows → serwer).

## Rezerwacje (FR-13–16)

- Grafik: `WeeklyAvailability` + `ArtistAbsence` (`PUT/GET /artists/:id/availability`, absences).
- Wolne sloty: `GET /artists/:id/slots?from&to&durationMinutes`.
- Sesje: `TattooSession` + Postgres `EXCLUDE USING gist` (brak nachodzenia aktywnych sesji artysty).
- Wielosesyjność: `sessionIndex` + `sessionCount` ze zgłoszenia (`GET /sessions/project/:submissionId`).
- UI: `/grafik`, `/rezerwacje`, panel rezerwacji na zgłoszeniu ACCEPTED.

## Panel administratora (FR-26–28)

- UI: `/admin`, `/admin/artysci`, `/admin/kalkulator`, `/admin/kalendarz` (tylko `ADMIN`).
- Artyści: `GET/POST /admin/artists`, `PATCH /admin/artists/:userId` — konto ARTIST + `ArtistProfile` (+ `hourlyRatePln`, `active`), domyślny grafik pon–pt.
- Kalkulator: tabela `PricingSettings` (singleton); `GET /pricing/settings` (public), `GET/PUT /admin/pricing`; `POST /pricing/estimate` i wycena przy zgłoszeniu czytają DB.
- Kalendarz: `GET /admin/calendar?from&to&artistId=` — sesje aktywne w zakresie, filtr artysty.

## Zmiana / odwołanie (FR-17)

- Okno klienta: `SESSION_CHANGE_MIN_HOURS` (domyślnie 48) przed `startsAt`.
- `AWAITING_DEPOSIT`: klient może anulować/przełożyć zawsze (hold zadatku).
- `CONFIRMED`: klient tylko w oknie; ARTIST sesji i ADMIN omijają.
- Anulowanie: `PATCH /sessions/:id/cancel` (jak wcześniej + polityka).
- Zmiana terminu: `PATCH /sessions/:id/reschedule` `{ startsAt, endsAt }` — ten sam rekord, EXCLUDE.
- Sloty przy przełożeniu: `GET /artists/:id/slots?...&excludeSessionId=` (bieżąca sesja nie blokuje siebie).
- Odpowiedź sesji: `canCancel`, `canReschedule`, `changeWindowHours`, `changeDeadlineAt`.
- Zadatek (przeniesienie / przepadek) = FR-20 — poza tym zakresem.

## Zadatek Stripe (FR-19)

Zadatek jest **jednorazowy na zgłoszenie (projekt)**: pierwsza rezerwacja tworzy PENDING; kolejne sesje tego samego `submissionId` nie generują drugiej płatności. Po `checkout.session.completed` potwierdzane są wszystkie sesje projektu w `AWAITING_DEPOSIT`.

- Kwota z env: `DEPOSIT_PERCENT` + `DEPOSIT_MIN_PLN` (domyślnie 30% / min 100 zł) od `finalPricePln`; bez wyceny → minimum.
- Hold: `DEPOSIT_HOLD_MINUTES` (domyślnie 60) — po wygaśnięciu `DepositPayment` → `EXPIRED`, sesja `CANCELLED` (EXCLUDE przestaje blokować).
- Checkout: `POST /sessions/:id/deposit/checkout` → Stripe Checkout Session (hosted).
- Potwierdzenie: wyłącznie webhook `POST /payments/webhook` (`checkout.session.completed`); `rawBody: true` w Nest.
- Awaryjne: `PATCH /sessions/:id/confirm` tylko `ADMIN`.
- Cron co minutę: `expireOverdueDeposits` + best-effort `stripe.checkout.sessions.expire`.
- UI: przycisk „Zapłać zadatek” na `/rezerwacje` i w panelu rezerwacji; powrót `?deposit=success|cancel`.
